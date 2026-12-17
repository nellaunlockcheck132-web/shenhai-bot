import { Semaphore } from '../../utils/semaphore.js';
import { cleanForTelegram, splitMessage, truncate, looksSecret, hostOf } from '../../utils/text.js';
import { tr } from '../../utils/lang.js';
import { parseSearchMarker } from '../../ai/engine/engine.js';
import { trimHistory, toApiMessages } from '../../ai/context/builder.js';
import { webResultsMessage } from '../../search/search.js';
import { toRichMarkdown, richChunks } from '../format/rich.js';

const MARKER_MIN = 24;
let draftSeq = 0;
const nextDraftId = () => (++draftSeq % 2000000000) + 1;

function startTyping(ctx, chatId) {
  let stopped = false;
  const tick = () => { if (!stopped) ctx.api.sendChatAction(chatId, 'typing').catch(() => {}); };
  tick();
  const t = setInterval(tick, 4000);
  return { stop() { stopped = true; clearInterval(t); } };
}

function createSender(ctx, chatId, opts = {}) {
  const { live = true, rich = true, drafts = false, draftId = 0, canStop = true, log = null, clearAbort = null } = opts;
  const st = { id: null, lastText: '', lastSent: 0, chain: Promise.resolve(), timer: null, buf: '', start: Date.now() };
  const plain = (t) => cleanForTelegram(t).slice(0, 4000);

  const flush = (force = false) => {
    st.chain = st.chain.then(async () => {
      if (!st.buf.trim()) return;
      const now = Date.now();
      if (!force && now - st.lastSent < 900) return;
      const text = plain(st.buf);
      if (!text || text === st.lastText) return;
      try {
        if (drafts) {
          await ctx.api.sendMessageDraft(chatId, draftId, text, { can_stop: canStop });
        } else if (st.id == null) {
          st.id = (await ctx.api.sendMessage(chatId, text)).message_id;
        } else {
          await ctx.api.editMessageText(chatId, st.id, text);
        }
        st.lastText = text;
        st.lastSent = now;
      } catch (e) {
        if (!/not modified/i.test(e.message)) log?.warn?.(`live send failed: ${e.message}`);
      }
    });
    return st.chain;
  };

  const dropStreamed = async () => {
    if (st.id != null) {
      const id = st.id;
      st.id = null;
      await ctx.api.deleteMessage(chatId, id).catch(() => {});
    }
  };

  const sendRich = async (markdown, extra = {}) => {
    const r = await ctx.api.sendRichMessage(chatId, { markdown }, extra);
    return r?.message_id ?? null;
  };

  return {
    draftId,
    push(d) {
      if (!live) return;
      st.buf += d;
      if (!st.timer && (st.buf.length >= 24 || Date.now() - st.start > 1200)) {
        flush(true);
        st.timer = setInterval(() => flush(), 900);
      }
    },
    async finish(final) {
      clearInterval(st.timer);
      await st.chain;
      clearAbort?.();
      const richText = rich ? toRichMarkdown(final) : '';
      try {
        await dropStreamed();
        if (rich && richText && /[^\s]/.test(richText)) {
          const chunks = richChunks(richText);
          for (const [i, c] of chunks.entries()) {
            try {
              await sendRich(c, i === 0 ? { reply_parameters: undefined } : {});
            } catch (e) {
              log?.warn?.(`rich send failed, plain fallback: ${String(e.message).slice(0, 140)}`);
              for (const part of splitMessage(cleanForTelegram(c), 4000)) await ctx.api.sendMessage(chatId, part);
            }
            if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 300));
          }
        } else {
          for (const part of splitMessage(cleanForTelegram(final), 4000)) {
            await ctx.api.sendMessage(chatId, part);
            await new Promise((r) => setTimeout(r, 300));
          }
        }
      } catch (e) {
        throw Object.assign(new Error(`telegram send failed: ${e.message}`), { code: 'telegram' });
      }
      st.buf = '';
    },
    async abort() {
      clearInterval(st.timer);
      await st.chain;
    },
  };
}

export function createResponder(svc) {
  const gate = new Semaphore(svc.config.maxConcurrentReplies);
  const ctrl = new AbortController();
  const log = svc.logger.child('respond');

  async function respond(ctx, { text = '', images = [], attachments = [], forceSearch = null, note = null, replyTo = null, model, collect = false } = {}) {
    return gate.run(() => run(ctx, { text, images, attachments, forceSearch, note, replyTo, model, collect }, ctrl.signal));
  }

  async function run(ctx, opts, signal) {
    const { config, repo, memory, personality, search, engine } = svc;
    const images = opts.images || [];
    const chat = ctx.chat;
    const from = ctx.from;
    const chatType = chat?.type || 'private';
    const isGroup = chatType !== 'private';
    const chatId = chat.id;
    const userId = from?.id ?? chatId;
    const lang = ctx.state.lang || 'en';
    const settings = ctx.state.settings || {};
    const userName = from?.first_name || from?.username || 'user';
    ctx.state.log = log;

    let userText = [opts.note, opts.text, ...opts.attachments].filter(Boolean).join('\n').trim() || tr(lang, 'image_default');
    userText = truncate(userText, config.maxMessageChars);
    let replyCtx = '';
    if (opts.replyTo && opts.replyTo.message_id !== ctx.message?.message_id) {
      const rt = opts.replyTo.text || opts.replyTo.caption || (opts.replyTo.photo ? '[photo]' : '');
      if (rt) replyCtx = `(${tr(lang, 'replying_to')} ${opts.replyTo.from?.first_name || 'someone'}: "${truncate(rt, 300)}")`;
    }

    if (config.dailyTokenLimitPerUser > 0 && repo.usageToday(userId).tokens >= config.dailyTokenLimitPerUser) {
      await Promise.resolve(ctx.reply?.(tr(lang, 'limit'))).catch(() => {});
      return null;
    }

    try {
      const beforeId = repo.lastMessageId(chatId) + 1;
      const ctxData = memory.contextFor({ chatId, userId, chatType, beforeId });
      const display = isGroup ? `${userName}: ${userText}${replyCtx ? ` ${replyCtx}` : ''}` : `${userText}${replyCtx ? `\n${replyCtx}` : ''}`;
      memory.addMessage({ chatId, userId, tgId: ctx.message?.message_id, role: 'user', content: isGroup ? display : userText, userName, meta: { images: (opts.images || []).length } });

      const system = personality.systemPrompt({ lang, userFacts: ctxData.userFacts, groupFacts: ctxData.groupFacts, participants: ctxData.participants, userName, groupName: chat.title });
      const history = trimHistory(ctxData.history, { maxMessages: config.maxContextMessages, maxTokens: config.contextTokenBudget });
      const messages = [
        { role: 'system', content: system },
        ...toApiMessages(history, { groupNames: false }),
        { role: 'user', content: images.length ? [{ type: 'text', text: display }, ...images.map((im) => ({ type: 'image_url', image_url: { url: im.url } }))] : display },
      ];

      const typing = opts.collect ? { stop() {} } : startTyping(ctx, chatId);
      const useDrafts = !opts.collect && !isGroup && config.drafts !== false;
      const draftId = useDrafts ? nextDraftId() : 0;
      let runSignal = signal;
      let clearAbort = () => {};
      if (useDrafts) {
        const runCtrl = new AbortController();
        const onAbort = () => runCtrl.abort();
        signal.addEventListener('abort', onAbort, { once: true });
        runSignal = runCtrl.signal;
        svc.aborts?.set(`${chatId}:${draftId}`, runCtrl);
        clearAbort = () => { svc.aborts?.delete(`${chatId}:${draftId}`); signal.removeEventListener('abort', onAbort); };
      }
      const sender = opts.collect
        ? { push() {}, async finish(final) { opts.collected = final; }, async abort() {} }
        : createSender(ctx, chatId, {
          live: config.liveEdit !== false && !isGroup,
          rich: config.richMessages !== false,
          drafts: useDrafts,
          draftId,
          log,
          clearAbort,
        });
      const st = { buf: '', release: false, results: [], t0: Date.now(), ttft: null };
      const onDelta = (d) => {
        if (st.ttft == null) st.ttft = Date.now() - st.t0;
        if (st.release) return sender.push(d);
        st.buf += d;
        if (st.buf.length < MARKER_MIN && !/\n/.test(st.buf)) return;
        if (/^\s*\[\[search:/i.test(st.buf)) return;
        st.release = true;
        sender.push(st.buf);
        st.buf = '';
      };
      const useModel = opts.model || settings.model || config.aiModel;
      let res;
      try {
        let query = opts.forceSearch;
        if (query) {
          st.results = await search.search(query);
          messages.push({ role: 'system', content: webResultsMessage(query, st.results, lang) });
        }
        res = await engine.complete({ messages, model: useModel, stream: true, onDelta, maxTokens: config.aiMaxTokens, chatId, userId, signal: runSignal });
        for (let i = 0; i < 2 && !st.release; i++) {
          const q = parseSearchMarker(res.content);
          if (!q) break;
          st.results = await search.search(q);
          messages.push({ role: 'assistant', content: res.content });
          messages.push({ role: 'system', content: webResultsMessage(q, st.results, lang) });
          res = await engine.complete({ messages, model: useModel, stream: true, onDelta, maxTokens: config.aiMaxTokens, chatId, userId, signal: runSignal });
        }
      } finally {
        typing.stop();
      }

      let final = cleanForTelegram(res.content) || tr(lang, 'errors.empty');
      if (st.results.length) {
        const links = st.results.slice(0, 4).map((r, i) => {
          const label = truncate(String(r.title || hostOf(r.url) || 'source').replace(/[[\]]/g, '').trim(), 80);
          return `[${i + 1}] [${label}](${r.url})`;
        }).join('\n');
        final += `\n\n---\n**${tr(lang, 'sources')}**\n${links}`;
      }
      await sender.finish(final);
      memory.addMessage({ chatId, userId, role: 'assistant', content: final, meta: { model: res.model, usage: res.usage } });
      memory.maybeExtract({ chatId, userId, chatType, lang }).catch((e) => log.warn(`extract: ${e.message}`));
      const vis = (res.usage?.completion_tokens || 0) - (res.usage?.completion_tokens_details?.reasoning_tokens || 0);
      const ms = Date.now() - st.t0;
      log.info(`<- ${chatId}/${userId} ${res.model} prompt=${res.usage?.prompt_tokens || '?'} completion=${res.usage?.completion_tokens || '?'} ttft=${st.ttft ?? '?'}ms total=${ms}ms vis_tok/s=${vis && ms ? (vis / (ms / 1000)).toFixed(0) : '?'}`);
      return final;
    } catch (e) {
      log.error(`respond failed: ${e.stack || e.message}`);
      if (signal.aborted || /telegram send failed/.test(e.message)) return null;
      const key = e.code === 'timeout' || e instanceof Error ? 'ai' : 'ai';
      await Promise.resolve(ctx.reply?.(tr(lang, `errors.${key}`))).catch(() => {});
      return null;
    }
  }

  return { respond, abortAll: () => ctrl.abort(), pending: gate.pending };
}

export { looksSecret };
