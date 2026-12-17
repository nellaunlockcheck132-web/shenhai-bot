import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../utils/lang.js';
import { truncate } from '../../utils/text.js';

const TEXT_LIKE = /^text\/|\/(json|csv|md|txt|log|xml|yaml|yml|toml|ini|py|js|ts|sh|c|cpp|go|rs|java|html|css|sql)$/i;
const albums = new Map();

async function download(ctx, fileId) {
  const f = await ctx.api.getFile(fileId);
  if (!f.file_path) throw new Error('telegram returned no file_path');
  const res = await fetch(`${svcRef.config.telegramApiRoot}/file/bot${svcRef.config.telegramBotToken}/${f.file_path}`, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`file download http ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
let svcRef;
export function registerMedia(bot, svc) {
  svcRef = svc;

function gate(ctx) {
  return ctx.chat.type === 'private' || ctx.state.addressed || ctx.state.randomReply;
}

  bot.on('message:photo', async (ctx) => {
    if (!gate(ctx)) return;
    const msg = ctx.message;
    const gid = msg.media_group_id;
    if (!gid) return handlePhotos(svc, ctx, [msg]);
    const a = albums.get(gid) || { msgs: [], timer: null };
    a.msgs.push(msg);
    clearTimeout(a.timer);
    a.timer = setTimeout(() => { albums.delete(gid); handlePhotos(svc, ctx, a.msgs).catch((e) => svc.logger.error(e.message)); }, 1500);
    albums.set(gid, a);
  });

  bot.on('message:document', async (ctx) => {
    if (!gate(ctx)) return;
    const d = ctx.message.document;
    const lang = ctx.state.lang;
    if (d.file_size && d.file_size > 20 * 1024 * 1024) return ctx.reply(tr(lang, 'errors.doc')).catch(() => {});
    const mime = d.mime_type || '';
    if (/^image\//.test(mime) || /\.(jpe?g|png|webp|gif|heic)$/i.test(d.file_name || '')) {
      const buf = await download(ctx, d.file_id);
      const img = await svc.media.prepareImage(buf, mime || 'image/jpeg');
      return svc.responder.respond(ctx, { text: ctx.message.caption || '', images: [img] });
    }
    if (/^video\//.test(mime)) {
      const buf = await download(ctx, d.file_id);
      return handleVideo(svc, ctx, buf, d.file_name || 'video.mp4', d.file_size);
    }
    if (TEXT_LIKE.test(mime) || TEXT_LIKE.test(d.file_name || '')) {
      const buf = await download(ctx, d.file_id);
      const content = buf.toString('utf8');
      return svc.responder.respond(ctx, { text: ctx.message.caption || tr(lang, 'image_default'), attachments: [`[attached file "${d.file_name}", ${content.length} chars]\n${truncate(content, 6000)}`] });
    }
    return ctx.reply(tr(lang, 'errors.doc')).catch(() => {});
  });

  bot.on('message:video', async (ctx) => {
    if (!gate(ctx)) return;
    const v = ctx.message.video;
    if (v.file_size && v.file_size > svc.config.maxMediaSizeMb * 1048576) return ctx.reply(tr(ctx.state.lang, 'errors.too_big')).catch(() => {});
    const buf = await download(ctx, v.file_id);
    await handleVideo(svc, ctx, buf, 'video.mp4', v.file_size);
  });

  bot.on(['message:voice', 'message:audio'], async (ctx) => {
    if (!gate(ctx)) return;
    const lang = ctx.state.lang;
    if (!svc.engine.stt) return ctx.reply(tr(lang, 'errors.voice')).catch(() => {});
    const a = ctx.message.voice || ctx.message.audio;
    if ((a.duration || 0) > 900) return ctx.reply(tr(lang, 'errors.voice')).catch(() => {});
    const f = await ctx.api.getFile(a.file_id);
    const buf = Buffer.from(await ctx.api.downloadFile(f.file_path));
    let text;
    try {
      text = await svc.engine.transcribe({ file: buf, filename: `voice.${a.mime_type === 'audio/ogg' ? 'ogg' : 'mp3'}`, language: lang === 'zh' ? 'zh' : lang });
    } catch (e) {
      svc.logger.warn(`stt failed: ${e.message}`);
      return ctx.reply(tr(lang, 'errors.voice')).catch(() => {});
    }
    await svc.responder.respond(ctx, { text: text.trim(), note: '[voice message transcript]' });
  });
}

async function handlePhotos(svc, ctx, msgs) {
  const lang = ctx.state.lang;

  const caption = msgs.find((m) => m.caption)?.caption || '';
  const images = [];
  for (const m of msgs.slice(0, svc.config.maxImages)) {
    const big = m.photo[m.photo.length - 1];
    const buf = await download(ctx, big.file_id);
    images.push(await svc.media.prepareImage(buf, 'image/jpeg'));
  }
  if (svc.engine.primaryVision()) {
    try { return await svc.responder.respond(ctx, { text: caption, images }); }
    catch (e) { svc.logger.warn(`primary vision failed, falling back to description: ${e.message}`); svc.engine.probe.vision[svc.config.aiModel] = false; }
  }
  const desc = await svc.engine.describeImages({ images: images.map((i) => i.url), chatId: ctx.chat.id, userId: ctx.from?.id });
  await svc.responder.respond(ctx, { text: caption, attachments: [`[image description: ${desc}]`] });
}

async function handleVideo(svc, ctx, buf, name, size) {
  const lang = ctx.state.lang;

  const dir = svc.media.tmpDir();
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  try {
    const { files, info } = await svc.media.extractFrames(file, 4);
    const frames = files.map((f) => ({ url: `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}` }));
    const desc = await svc.engine.describeImages({ images: frames.map((f) => f.url), chatId: ctx.chat.id, userId: ctx.from?.id, question: 'These are frames sampled from one video, in order. Describe what happens in the video chronologically, including any on-screen text.' });
    let transcript = '';
    if (svc.engine.stt) {
      try {
        const { file: wav } = await svc.media.extractAudio(file);
        transcript = await svc.engine.transcribe({ file: fs.readFileSync(wav), filename: 'audio.wav' });
      } catch (e) { svc.logger.warn(`video stt failed: ${e.message}`); }
    }
    const meta = `duration ${Math.round(info.duration)}s, ${info.width}x${info.height}, ${(size / 1048576).toFixed(1)} MB`;
    await svc.responder.respond(ctx, { text: ctx.message.caption || '', attachments: [`[video: ${meta}]\nframes: ${desc || 'unavailable'}${transcript ? `\naudio transcript: ${truncate(transcript, 2000)}` : ''}`] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
