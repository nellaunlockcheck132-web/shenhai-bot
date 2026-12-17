import fs from 'node:fs';
import { InputFile, InlineKeyboard } from 'grammy';
import { tr } from '../../utils/lang.js';
import { replyPrivately } from '../../utils/telegram.js';
import { truncate } from '../../utils/text.js';
import { fmtDur } from '../../music/index.js';

const cache = new Map();
const TTL = 10 * 60 * 1000;

const clean = (s) => String(s || '').replace(/[_*`[\]()]/g, ' ').replace(/\s+/g, ' ').trim();

function line(c, i, lang) {
  const badge = c.lossless ? '💎' : '🎧';
  const bits = [c.lossless ? (lang === 'ru' ? 'лосслесс' : 'lossless') : 'lossy', c.source];
  if (c.duration) bits.push(fmtDur(c.duration));
  if (c.qualityHint) bits.push(c.qualityHint);
  if (c.size) bits.push(`${Math.round(c.size / 1048576)} MB`);
  return `${badge} ${i + 1}. ${truncate(clean(c.title), 60)}\n   ${clean(c.artist) || '?'} · ${bits.join(' · ')}`;
}

export async function sendTrack(svc, ctx, c) {
  const lang = ctx.state.lang || 'en';
  let track;
  try {
    track = await svc.music.resolve(c);
  } catch (e) {
    svc.logger.warn(`music resolve ${c.source}: ${e.message}`);
    const key = e.code === 'too_big' ? 'music_too_big' : e.code === 'preview' ? 'music_preview' : 'music_fail';
    return replyPrivately(ctx, tr(lang, `errors.${key}`));
  }
  const q = svc.music.qualityLabel(track.info);
  const caption = [
    track.title || c.title,
    track.artist || c.artist,
    [q, track.info.duration ? fmtDur(track.info.duration) : '', `${(track.info.size / 1048576).toFixed(1)} MB`].filter(Boolean).join(' · '),
    c.source === 'archive' ? c.page : '',
  ].filter(Boolean).join('\n');
  try {
    const buf = fs.readFileSync(track.file);
    const lossless = /flac|wav|alac|ape/i.test(track.info.codec) || /\.(flac|wav)$/i.test(track.file);
    if (lossless) {
      await ctx.api.sendDocument(ctx.chat.id, new InputFile(buf, `track.${track.file.split('.').pop()}`), {
        caption, performer: clean(track.artist), title: clean(track.title), duration: Math.round(track.info.duration) || undefined,
      });
    } else {
      await ctx.api.sendAudio(ctx.chat.id, new InputFile(buf, `track.${track.file.split('.').pop()}`), {
        caption, performer: clean(track.artist), title: clean(track.title), duration: Math.round(track.info.duration) || undefined,
      });
    }
    svc.repo.addMessage({ chatId: ctx.chat.id, userId: ctx.from?.id, role: 'assistant', content: `[sent track: ${clean(track.title)} - ${clean(track.artist)} (${q})]`, meta: { music: c.source } });
    svc.logger.info(`music: sent ${c.source} ${q} ${(track.info.size / 1048576).toFixed(1)}MB "${clean(track.title).slice(0, 40)}"`);
  } catch (e) {
    svc.logger.warn(`music send failed: ${e.message}`);
    await replyPrivately(ctx, tr(lang, 'errors.music_send'));
  } finally {
    svc.music.cleanup(track.dir);
  }
}

export function registerMusic(bot, svc) {
  bot.command('music', async (ctx) => {
    const lang = ctx.state.lang || 'en';
    const query = (ctx.match || '').trim();
    if (!query) return replyPrivately(ctx, tr(lang, 'music_usage'));
    const wait = await replyPrivately(ctx, tr(lang, 'music_searching'));
    let results = [];
    try {
      results = await svc.music.search(query, { limit: 5 });
    } catch (e) {
      svc.logger.warn(`music search failed: ${e.message}`);
    }
    if (!results.length) return ctx.api.editMessageText(ctx.chat.id, wait.message_id, tr(lang, 'music_none')).catch(() => replyPrivately(ctx, tr(lang, 'music_none')));
    const key = `${ctx.chat.id}:${ctx.from?.id}`;
    cache.set(key, { results, at: Date.now() });
    const kb = new InlineKeyboard();
    results.forEach((c, i) => kb.text(`${c.lossless ? '💎' : '🎧'} ${i + 1} · ${truncate(clean(c.title), 25)}`, `mu:${i}`).row());
    const text = `${tr(lang, 'music_results')}\n\n${results.map((c, i) => line(c, i, lang)).join('\n\n')}`;
    return ctx.api.editMessageText(ctx.chat.id, wait.message_id, truncate(text, 4000), { reply_markup: kb }).catch(() => replyPrivately(ctx, truncate(text, 4000), { reply_markup: kb }));
  });

  bot.callbackQuery(/^mu:(\d+)$/, async (ctx) => {
    const lang = ctx.state.lang || 'en';
    const key = `${ctx.chat.id}:${ctx.from?.id}`;
    const hit = cache.get(key);
    if (!hit || Date.now() - hit.at > TTL) {
      await ctx.answerCallbackQuery({ text: tr(lang, 'music_stale'), show_alert: false }).catch(() => {});
      return;
    }
    const c = hit.results[Number(ctx.match[1])];
    if (!c) return ctx.answerCallbackQuery().catch(() => {});
    await ctx.answerCallbackQuery({ text: tr(lang, 'music_fetching') }).catch(() => {});
    await sendTrack(svc, ctx, c);
  });
}
