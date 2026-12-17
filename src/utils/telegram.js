export async function replyPrivately(ctx, text, extra = {}) {
  const isGroup = ctx.chat && ctx.chat.type !== 'private';
  if (isGroup && ctx.from?.id) {
    try {
      return await ctx.api.sendMessage(ctx.chat.id, text, {
        ...extra,
        ephemeral_message_parameters: { receiver_user_id: ctx.from.id },
      });
    } catch {
      // ephemeral messages are best effort; fall through to a normal reply
    }
  }
  return ctx.reply(text, extra);
}

export async function tryCall(fn, fallback = null) {
  try { return await fn(); } catch { return fallback; }
}
