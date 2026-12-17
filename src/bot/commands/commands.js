import { InlineKeyboard } from 'grammy';
import { tr } from '../../utils/lang.js';
import { fmtUptime } from '../../utils/text.js';
import { replyPrivately, escapeHtml } from '../../utils/telegram.js';
import { registerMusic } from './music.js';

const LANGS = ['auto', 'ru', 'en', 'zh'];
const PROBS = [0, 0.03, 0.1, 0.25];

function on(v) { return v ? '✅' : '◾'; }
function pct(p) { return `${Math.round(Number(p) * 100)}%`; }

export function keyboard(ctx) {
  const s = ctx.state.settings || {};
  const lang = ctx.state.lang || 'en';
  const isGroup = ctx.chat?.type !== 'private';
  const kb = new InlineKeyboard();
  kb.text(`${tr(lang, 'settings.lang')}:`).row();
  LANGS.forEach((l) => kb.text(`${l === 'auto' ? tr(lang, 'settings.auto') : l.toUpperCase()} ${(s.lang || 'auto') === l ? '●' : '○'}`, `set:lang:${l}`));
  kb.row().text(`${tr(lang, 'settings.mem')}: ${on(s.memory !== false)}`, 'set:mem:toggle');
  if (isGroup) {
    kb.row().text(`${tr(lang, 'settings.react')}: ${on(s.reactions !== false)}`, 'set:react:toggle');
    kb.row();
    PROBS.forEach((p) => kb.text(`${pct(s.reply_probability ?? 0.03) === pct(p) ? '●' : '○'} ${pct(p)}`, `set:prob:${p}`));
    kb.row().text(`${tr(lang, 'settings.mention')}: ${on(!!s.mention_only)}`, 'set:mention:toggle');
  }
  kb.row().text(`✖ ${tr(lang, 'settings.close')}`, 'set:close');
  return kb;
}

export function registerCommands(bot, svc) {
  const { config, repo } = svc;

  const ownerOnly = (ctx) => ctx.state.isOwner;
  const reply = (ctx, key, vars) => replyPrivately(ctx, tr(ctx.state.lang || 'en', key, vars));

  bot.command('start', (ctx) => reply(ctx, 'start'));
  bot.command('help', (ctx) => reply(ctx, 'help'));
  bot.command('about', (ctx) => replyPrivately(ctx, svc.personality.about(ctx.state.lang) + `\n\n${tr(ctx.state.lang, 'about')}`));

  bot.command('settings', (ctx) => ctx.reply(tr(ctx.state.lang, 'settings.title'), { parse_mode: 'HTML', reply_markup: keyboard(ctx) }));

  bot.on('callback_query:data', async (ctx, next) => {
    const lang = ctx.state.lang || 'en';
    const data = ctx.callbackQuery.data || '';
    if (!data.startsWith('set:')) return next();
    const [, key, val] = data.split(':');
    const isGroup = ctx.chat?.type !== 'private';
    const canChangeChat = ctx.state.isOwner || !isGroup;
    try {
      if (key === 'close') {
        await ctx.answerCallbackQuery();
        return ctx.deleteMessage();
      }
      if (key === 'lang') { repo.setUserSettings(ctx.from.id, { lang: val }); }
      else if (key === 'mem') { const cur = ctx.state.settings?.memory !== false; repo.setUserSettings(ctx.from.id, { memory: !cur }); }
      else if (!canChangeChat) { return ctx.answerCallbackQuery({ text: tr(lang, 'settings.group_only'), show_alert: true }); }
      else if (key === 'react') { const cur = ctx.state.settings?.reactions !== false; repo.setChatSettings(ctx.chat.id, { reactions: !cur }); }
      else if (key === 'prob') { repo.setChatSettings(ctx.chat.id, { reply_probability: Number(val) }); }
      else if (key === 'mention') { const cur = !!ctx.state.settings?.mention_only; repo.setChatSettings(ctx.chat.id, { mention_only: !cur }); }
      const fresh = { ...(repo.getChat(ctx.chat.id)?.settings || {}), ...(repo.getUser(ctx.from.id)?.settings || {}) };
      ctx.state.settings = fresh;
      await ctx.answerCallbackQuery({ text: tr(lang, 'settings.saved') });
      await ctx.editMessageReplyMarkup({ reply_markup: keyboard(ctx) });
    } catch (e) {
      svc.logger.warn(`settings callback: ${e.message}`);
      ctx.answerCallbackQuery().catch(() => {});
    }
  });

  bot.command('memory', (ctx) => {
    const lang = ctx.state.lang || 'en';
    const args = (ctx.match || '').trim();
    const userId = ctx.from.id;
    if (args === 'off') { repo.setUserSettings(userId, { memory: false }); return replyPrivately(ctx, tr(lang, 'memory.off')); }
    if (args === 'on') { repo.setUserSettings(userId, { memory: true }); return replyPrivately(ctx, tr(lang, 'memory.on')); }
    if (/^forget\s+all$/i.test(args)) { repo.deleteAllMemories(userId); return replyPrivately(ctx, tr(lang, 'memory.forgotten_all')); }
    const fm = /^forget\s+(\d+)$/i.exec(args);
    if (fm) { repo.deleteMemory(Number(fm[1]), userId); return replyPrivately(ctx, tr(lang, 'memory.forgotten')); }
    const isGroup = ctx.chat.type !== 'private';
    const userFacts = repo.listMemories(userId, { limit: 30 });
    const groupFacts = isGroup && ctx.state.isOwner ? repo.listMemories(null, { chatId: ctx.chat.id, limit: 10 }) : [];
    if (!userFacts.length && !groupFacts.length) return replyPrivately(ctx, `${tr(lang, 'memory.empty')}\n\n${tr(lang, 'memory.usage')}`);
    const lines = [tr(lang, 'memory.header'), ...userFacts.map((m) => `• <b>#${m.id}</b> ${escapeHtml(m.content)}`)];
    if (groupFacts.length) lines.push('', '🧩 <b>group:</b>', ...groupFacts.map((m) => `• <b>#${m.id}</b> ${escapeHtml(m.content)}`));
    lines.push('', tr(lang, 'memory.usage'));
    return replyPrivately(ctx, lines.join('\n'));
  });

  bot.command('remember', (ctx) => {
    const lang = ctx.state.lang || 'en';
    const text = (ctx.match || '').trim();
    if (!text) return replyPrivately(ctx, '/remember <text>');
    repo.addMemory({ userId: ctx.from.id, chatId: null, kind: 'note', content: text.slice(0, 300) });
    return replyPrivately(ctx, tr(lang, 'saved'));
  });

  bot.command('clear', (ctx) => {
    const lang = ctx.state.lang || 'en';
    if (ctx.chat.type !== 'private' && !ctx.state.isOwner) return replyPrivately(ctx, tr(lang, 'denied'));
    repo.clearChatHistory(ctx.chat.id);
    return replyPrivately(ctx, tr(lang, 'cleared'));
  });

  bot.command('web', (ctx) => {
    const q = (ctx.match || '').trim();
    if (!q) return ctx.reply('/web <query>');
    return svc.responder.respond(ctx, { text: q, forceSearch: q, note: '[web search requested]' });
  });

  registerMusic(bot, svc);

  bot.command('stats', (ctx) => {
    const lang = ctx.state.lang || 'en';
    const userId = ctx.from.id;
    const today = repo.usageToday(userId);
    const lines = [tr(lang, 'stats.you', { msgs: repo.countUserMessages(userId), req: today.requests, tok: today.tokens, total: repo.totalTokensUser(userId) })];
    if (ctx.state.isOwner) {
      const c = repo.counts();
      const d = repo.statsToday();
      const rss = Math.round(process.memoryUsage().rss / 1048576);
      lines.push('', tr(lang, 'stats.global', { uptime: fmtUptime(Date.now() - svc.startedAt), rss, users: c.users, chats: c.chats, msgs: c.messages, req: d.r, tok: d.t }));
    }
    return replyPrivately(ctx, lines.join('\n'));
  });

  bot.command('restart', (ctx) => {
    if (!ownerOnly(ctx)) return replyPrivately(ctx, tr(ctx.state.lang, 'denied'));
    svc.logger.info('restart requested by owner');
    setTimeout(() => process.exit(0), 400);
    return ctx.reply(tr(ctx.state.lang, 'restart'));
  });

  const banCmd = (block) => (ctx) => {
    if (!ownerOnly(ctx)) return replyPrivately(ctx, tr(ctx.state.lang, 'denied'));
    const id = Number((ctx.match || '').trim());
    if (!id) return ctx.reply(`/ban <user_id>`);
    repo.setBlocked(id, block);
    return ctx.reply(tr(ctx.state.lang, block ? 'banned' : 'unbanned'));
  };
  bot.command('ban', banCmd(true));
  bot.command('unban', banCmd(false));

  bot.on('my_chat_member', async (ctx) => {
    const m = ctx.myChatMember;
    if (m.chat.type === 'private') return;
    if (m.new_chat_member.status === 'member' || m.new_chat_member.status === 'administrator') {
      await ctx.reply(tr('ru', 'group_greeting') + '\n' + tr('en', 'group_greeting') + '\n' + tr('zh', 'group_greeting'), { parse_mode: 'HTML' }).catch(() => {});
    }
  });
  bot.on('message:new_chat_members', async (ctx) => {
    if (ctx.message.new_chat_members.some((u) => u.id === ctx.me.id)) {
      await ctx.reply(tr('ru', 'group_greeting') + '\n' + tr('en', 'group_greeting') + '\n' + tr('zh', 'group_greeting'), { parse_mode: 'HTML' }).catch(() => {});
    }
  });
}
