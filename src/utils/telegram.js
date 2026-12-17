export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function stripHtml(s) {
  return String(s ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export async function replyPrivately(ctx, text, extra = {}) {
  const isGroup = ctx.chat && ctx.chat.type !== 'private';
  const send = async (t, ex) => {
    if (isGroup && ctx.from?.id) {
      try {
        return await ctx.api.sendMessage(ctx.chat.id, t, {
          ...ex,
          ephemeral_message_parameters: { receiver_user_id: ctx.from.id },
        });
      } catch {
        // ephemeral messages are best effort; fall through to a normal reply
      }
    }
    return ctx.reply(t, ex);
  };
  const opts = { parse_mode: 'HTML', ...extra };
  try {
    return await send(text, opts);
  } catch (e) {
    const msg = String(e?.description || e?.message || '');
    if (!/parse|entit|tag|unsupported start/i.test(msg)) throw e;
    const { parse_mode, ...plain } = opts;
    return send(stripHtml(text), plain);
  }
}

export async function tryCall(fn, fallback = null) {
  try { return await fn(); } catch { return fallback; }
}
