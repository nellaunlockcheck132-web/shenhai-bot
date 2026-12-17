import { isTikTokUrl, extractUrls } from '../../utils/text.js';

function addressedToBot(ctx) {
  const msg = ctx.message;
  if (!msg) return false;
  const me = ctx.me;
  if (!me) return false;
  const uname = `@${me.username}`.toLowerCase();
  for (const e of msg.entities || []) {
    if (e.type === 'mention' && (msg.text || '').slice(e.offset, e.offset + e.length).toLowerCase() === uname) return true;
    if (e.type === 'text_mention' && e.user?.id === me.id) return true;
  }
  const text = (msg.text || '').toLowerCase();
  if (text.includes(me.username.toLowerCase()) || text.includes(me.first_name?.toLowerCase() || '\u0000')) return true;
  if (msg.reply_to_message?.from?.id === me.id) return true;
  if (msg.caption && (msg.caption_entities || []).some((e) => e.type === 'text_mention' && e.user?.id === me.id)) return true;
  return false;
}

export function groups(svc) {
  const { config, repo, reactions } = svc;
  return async (ctx, next) => {
    const chat = ctx.chat;
    if (ctx.guestMessage) return next();
    if (!chat || chat.type === 'private') return next();
    if (ctx.callbackQuery || ctx.myChatMember) return next();
    const msg = ctx.message;
    if (!msg) return next();
    if ((msg.text || '').startsWith('/')) return next();

    const s = ctx.state.settings || {};
    if (s.group_enabled === false) return;
    const addressed = addressedToBot(ctx);
    ctx.state.addressed = addressed;

    if (!addressed && s.mention_only) return;
    if (!addressed) {
      const p = s.reply_probability ?? config.groupReplyProbability;
      if (Math.random() >= Number(p)) {
        const text = msg.text || msg.caption || '';
        if (text && !looksLikeCommandNoise(text)) {
          repo.addMessage({ chatId: chat.id, userId: ctx.from?.id, tgId: msg.message_id, role: 'user', content: truncateForContext(text), userName: ctx.from?.first_name || ctx.from?.username || 'user' });
        }
        const emoji = await reactions.decide({ text: msg.text || msg.caption || '', chatId: chat.id, isGroup: true, enabled: s.reactions !== false, userId: ctx.from?.id });
        if (emoji && !reactions.limited(chat.id)) await reactions.react(ctx, emoji);
        return;
      }
      ctx.state.randomReply = true;
    }
    if (reactions.limited(chat.id) === false && s.reactions !== false && Math.random() < 0.08) {
      const emoji = reactions.candidate(msg.text || msg.caption || '');
      if (emoji) reactions.react(ctx, emoji).catch(() => {});
    }
    await next();
  };
}

const looksLikeCommandNoise = (t) => !/[\p{L}\p{N}]/u.test(t);
const truncateForContext = (t) => (t.length > 2000 ? t.slice(0, 2000) : t);

export function findTikTok(text) {
  return extractUrls(text).find(isTikTokUrl) || null;
}
