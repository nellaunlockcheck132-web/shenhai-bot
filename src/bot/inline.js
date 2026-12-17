import { tr, detectLang } from '../utils/lang.js';
import { truncate, splitMessage } from '../utils/text.js';

const ANSWER_TTL = 10 * 60 * 1000;

export function registerInline(bot, svc) {
  const log = svc.logger.child('inline');
  const windows = new Map();
  const cache = new Map();

  const allow = (userId) => {
    const t = Date.now();
    const arr = (windows.get(userId) || []).filter((x) => t - x < 60e3);
    if (arr.length >= 8) { windows.set(userId, arr); return false; }
    arr.push(t);
    windows.set(userId, arr);
    return true;
  };

  const virtualChat = (userId) => -Math.abs(userId);

  bot.on('inline_query', async (ctx) => {
    const q = ctx.inlineQuery;
    const text = (q.query || '').trim();
    const userId = ctx.from?.id ?? 0;
    if (!text) {
      const uname = ctx.me?.username || 'bot';
      return ctx.answerInlineQuery([{
        type: 'article', id: 'hint', title: '✨ спроси меня',
        description: `напиши вопрос после @${uname} — отвечу прямо в чате`,
        input_message_content: { message_text: `✨ спроси меня: @${uname} <вопрос>` },
      }], { cache_time: 5, is_personal: true }).catch(() => {});
    }
    if (!allow(userId)) {
      return ctx.answerInlineQuery([], { cache_time: 3, is_personal: true, button: { text: 'слишком часто', start_parameter: 'slow' } }).catch(() => {});
    }
    const settings = svc.repo.getUser(userId)?.settings || {};
    const lang = settings.lang && settings.lang !== 'auto' ? settings.lang : detectLang(text) || 'ru';
    const ctxLike = {
      api: ctx.api,
      chat: { id: virtualChat(userId), type: 'private' },
      from: ctx.from,
      me: ctx.me,
      message: null,
      state: { lang, settings, isOwner: userId === svc.config.ownerId },
      reply: async () => null,
    };
    let answer = '';
    try {
      answer = await svc.responder.respond(ctxLike, { text, note: '[asked through inline mode from some chat]', collect: true });
    } catch (e) {
      log.warn(`inline model call failed: ${e.message}`);
    }
    if (!answer) answer = tr(lang, 'errors.ai');
    const parts = splitMessage(answer, 4000);
    const body = parts.length > 1 ? parts[0] : answer;
    cache.set(`${userId}:${text.toLowerCase()}`, { answer, at: Date.now() });
    try {
      await ctx.answerInlineQuery([{
        type: 'article',
        id: String(Date.now()),
        title: `✨ ${truncate(text, 60)}`,
        description: `💬 ${truncate(answer.replace(/\s+/g, ' '), 120)}`,
        input_message_content: { message_text: body },
      }], { cache_time: 0, is_personal: true });
      log.info(`inline answer for ${userId} (${answer.length} chars)`);
    } catch (e) {
      log.error(`answerInlineQuery failed: ${e.message}`);
    }
  });

  bot.on('chosen_inline_result', async (ctx) => {
    const r = ctx.chosenInlineResult;
    if (!r?.result_id) return;
    const hit = cache.get(`${ctx.from?.id}:${(r.query || '').toLowerCase()}`);
    if (!hit || Date.now() - hit.at > ANSWER_TTL) return;
    svc.repo.addMessage({ chatId: virtualChat(ctx.from.id), userId: ctx.from.id, role: 'user', content: r.query, userName: ctx.from.first_name });
    svc.repo.addMessage({ chatId: virtualChat(ctx.from.id), userId: ctx.from.id, role: 'assistant', content: hit.answer, meta: { inline: r.inline_message_id } });
    cache.delete(`${ctx.from?.id}:${(r.query || '').toLowerCase()}`);
  });
}
