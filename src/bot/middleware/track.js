import { detectLang, tr } from '../../utils/lang.js';

export function track(svc) {
  return async (ctx, next) => {
    const u = ctx.from;
    const c = ctx.chat;
    if (!ctx.state || typeof ctx.state !== 'object') ctx.state = {};
    if (u && !u.is_bot) svc.repo.upsertUser({ id: u.id, username: u.username, first_name: u.first_name, last_name: u.last_name });
    if (c) svc.repo.upsertChat({ id: c.id, type: c.type, title: c.title, username: c.username });
    const user = u ? svc.repo.getUser(u.id) : null;
    const chat = c ? svc.repo.getChat(c.id) : null;
    ctx.state.user = user;
    ctx.state.chat = chat;
    ctx.state.isOwner = !!u && u.id === svc.config.ownerId;
    if (user?.blocked) return;
    const text = ctx.message?.text || ctx.message?.caption || '';
    const settings = { ...(chat?.settings || {}), ...(user?.settings || {}) };
    ctx.state.settings = settings;
    const detected = text && !text.startsWith('/') ? detectLang(text) : null;
    if (detected && detected !== user?.lang) svc.repo.setUserLang(ctx.from.id, detected);
    const lang = settings.lang && settings.lang !== 'auto'
      ? settings.lang
      : detected || user?.lang || (u?.language_code ? u.language_code.slice(0, 2) : null) || 'en';
    ctx.state.lang = ['ru', 'en', 'zh'].includes(lang) ? lang : 'en';
    await next();
  };
}

export function rateLimit(svc) {
  const window = new Map();
  const limit = svc.config.rateLimitPerMin;
  const warned = new Map();
  return async (ctx, next) => {
    const id = ctx.from?.id;
    if (!id || !ctx.message || ctx.message.text?.startsWith('/')) return next();
    const t = Date.now();
    const arr = (window.get(id) || []).filter((x) => t - x < 60e3);
    if (arr.length >= limit) {
      if (!(warned.get(id) > t - 60e3)) {
        warned.set(id, t);
        await ctx.reply(tr(ctx.state.lang, 'rate')).catch(() => {});
      }
      return;
    }
    arr.push(t);
    window.set(id, arr);
    await next();
  };
}
