import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../utils/lang.js';
import { truncate, splitMessage } from '../../utils/text.js';

async function fetchFile(svc, ctx, fileId) {
  const f = await ctx.api.getFile(fileId);
  if (!f.file_path) throw new Error('no file_path');
  const res = await fetch(`${svc.config.telegramApiRoot}/file/bot${svc.config.telegramBotToken}/${f.file_path}`, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`download http ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function stripMention(text, username) {
  const t = String(text || '');
  const u = username ? `@${username}` : null;
  return (u ? t.split(u).join(' ') : t).replace(/\s{2,}/g, ' ').trim();
}

export function registerGuest(bot, svc) {
  const log = svc.logger.child('guest');

  bot.on('guest_message', async (ctx) => {
    const msg = ctx.guestMessage || ctx.message;
    if (!msg?.guest_query_id) {
      log.debug(`guest update without guest_query_id in chat ${ctx.chat?.id}`);
      return;
    }
    const lang = ctx.state.lang || 'en';
    const chatId = ctx.chat?.id ?? 0;
    const userId = ctx.from?.id ?? chatId;
    const fromName = ctx.from?.first_name || ctx.from?.username || 'user';
    const clean = stripMention(msg.text || msg.caption || '', ctx.me?.username);
    const replyTo = msg.reply_to_message;
    const images = [];

    try {
      if (msg.photo?.length) {
        const big = msg.photo[msg.photo.length - 1];
        const buf = await fetchFile(svc, ctx, big.file_id);
        images.push(await svc.media.prepareImage(buf, 'image/jpeg'));
      } else if (msg.sticker) {
        const st = msg.sticker;
        try {
          const buf = await fetchFile(svc, ctx, st.thumbnail?.file_id || st.file_id);
          if (/\.(png|jpg|jpeg|webp)$/i.test(st.file_name || '') || st.is_animated === false) {
            const img = await svc.media.prepareImage(buf, /\.png$/i.test(st.file_name || '') ? 'image/png' : 'image/jpeg');
            images.push(img);
          }
        } catch {}
      } else if (msg.document && /^image\//.test(msg.document.mime_type || '')) {
        const buf = await fetchFile(svc, ctx, msg.document.file_id);
        images.push(await svc.media.prepareImage(buf, msg.document.mime_type));
      } else if (msg.video || msg.animation) {
        const v = msg.video || msg.animation;
        try {
          const buf = await fetchFile(svc, ctx, v.file_id);
          const dir = svc.media.tmpDir();
          const file = path.join(dir, 'v.mp4');
          fs.writeFileSync(file, buf);
          const { files } = await svc.media.extractFrames(file, 4);
          for (const f of files) images.push(await svc.media.prepareImage(fs.readFileSync(f), 'image/jpeg'));
          fs.rmSync(dir, { recursive: true, force: true });
        } catch (e) { log.warn(`guest video frames failed: ${e.message}`); }
      }
    } catch (e) {
      log.warn(`guest attachment failed: ${e.message}`);
    }

    const note = `[guest summon in a chat you are not a member of; the message comes from ${fromName}]`;
    let text;
    try {
      text = await svc.responder.respond(ctx, {
        text: clean || '',
        images,
        note: clean ? note : `${note} ${tr(lang, 'image_default')}`,
        attachments: [],
        replyTo,
        collect: true,
      });
    } catch (e) {
      log.error(`guest respond failed: ${e.message}`);
    }
    if (!text) return;

    const parts = splitMessage(text, 4000);
    const body = parts.length > 1 ? `${parts[0]}\n...` : text;
    try {
      await ctx.answerGuestQuery({
        type: 'article',
        id: String(msg.message_id || Date.now()),
        title: truncate(text.replace(/\s+/g, ' '), 60),
        description: truncate(text.replace(/\s+/g, ' '), 120),
        input_message_content: { message_text: body },
      });
      log.info(`guest answer in chat ${chatId} for ${userId}`);
    } catch (e) {
      log.error(`answerGuestQuery failed: ${e.message}`);
    }
  });
}
