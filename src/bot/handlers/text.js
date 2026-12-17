import { findTikTok } from '../middleware/groups.js';
import { isTikTokUrl, extractUrls, truncate } from '../../utils/text.js';
import { tr } from '../../utils/lang.js';
import { InputFile } from 'grammy';
import fs from 'node:fs';

export function registerText(bot, svc) {
  bot.on('message:text', async (ctx) => {
    const tt = findTikTok(ctx.message.text);
    if (tt && !(ctx.chat.type !== 'private' && !ctx.state.addressed && !ctx.state.randomReply)) return sendTikTok(svc, ctx, tt);
    if (ctx.chat.type !== 'private' && !ctx.state.addressed && !ctx.state.randomReply) return;
    const text = ctx.message.text;
    await svc.responder.respond(ctx, { text, replyTo: ctx.message.reply_to_message });
  });

  bot.on('message:sticker', async (ctx) => {
    if (ctx.chat.type !== 'private' && !ctx.state.addressed) return;
    const st = ctx.message.sticker;
    await svc.responder.respond(ctx, { text: '', note: `[${ctx.from.first_name} sent a sticker: ${st.emoji || ''} from set "${st.set_name}"]` });
  });

  bot.on('edited_message', async (ctx) => {
    if (ctx.chat?.type === 'private' && ctx.editedMessage?.text) {
      await svc.responder.respond(ctx, { text: ctx.editedMessage.text, replyTo: ctx.editedMessage.reply_to_message, note: '[edited message]' });
    }
  });
}

export async function sendTikTok(svc, ctx, url) {
  const lang = ctx.state.lang || 'en';
  const wait = await ctx.reply(tr(lang, 'downloading')).catch(() => null);
  try {
    const r = await svc.media.downloadTikTok(url);
    const caption = [r.title, r.uploader ? `@${r.uploader}` : ''].filter(Boolean).join('\n').slice(0, 1000) || undefined;
    await ctx.api.sendVideo(ctx.chat.id, new InputFile(fs.readFileSync(r.file), 'video.mp4'), { caption, supports_streaming: true, reply_to_message_id: ctx.message.message_id });
    if (wait) ctx.api.deleteMessage(ctx.chat.id, wait.message_id).catch(() => {});
    svc.repo.addMessage({ chatId: ctx.chat.id, userId: ctx.from?.id, tgId: ctx.message.message_id, role: 'user', content: `[sent tiktok video: ${truncate(r.title, 100)}]`, userName: ctx.from?.first_name });
  } catch (e) {
    if (wait) ctx.api.deleteMessage(ctx.chat.id, wait.message_id).catch(() => {});
    const key = e.code === 'too_big' ? 'too_big' : 'media';
    await ctx.reply(tr(lang, `errors.${key}`)).catch(() => {});
    svc.logger.warn(`tiktok: ${e.message}`);
  } finally {
    svc.media.cleanupTemp();
  }
}

export { isTikTokUrl, extractUrls };
