import { Bot } from 'grammy';
import { track, rateLimit } from './middleware/track.js';
import { groups } from './middleware/groups.js';
import { registerCommands } from './commands/commands.js';
import { registerText } from './handlers/text.js';
import { registerMedia } from './handlers/media.js';
import { registerGuest } from './handlers/guest.js';
import { registerInline } from './inline.js';
import { createResponder } from './handlers/respond.js';
import { LruSet } from '../utils/semaphore.js';
import { tr } from '../utils/lang.js';
import { sleep } from '../utils/text.js';

export function createBot(svc) {
  const { config, logger: log } = svc;
  const bot = new Bot(config.telegramBotToken, { client: { apiRoot: config.telegramApiRoot, baseFetchConfig: { compress: true } } });
  svc.responder = createResponder(svc);
  bot.use(track(svc));
  bot.use(rateLimit(svc));
  bot.use(groups(svc));
  registerCommands(bot, svc);
  registerMedia(bot, svc);
  registerGuest(bot, svc);
  registerInline(bot, svc);
  bot.on('stopped_message_generation', (ctx) => {
    const s = ctx.update.stopped_message_generation;
    if (!s) return;
    const key = `${s.chat.id}:${s.draft_id}`;
    const ctrl = svc.aborts?.get(key);
    if (ctrl) { svc.aborts.delete(key); ctrl.abort(); log.info(`generation stopped by user in ${s.chat.id}`); }
  });
  registerText(bot, svc);
  bot.catch((err) => {
    const e = err.error;
    log.error(`handler error: ${e?.stack || e}`);
    const ctx = err.ctx;
    if (ctx?.chat?.id && !/too many requests|flood/i.test(String(e?.message))) {
      ctx.api.sendMessage(ctx.chat.id, tr(ctx.state?.lang || 'en', 'errors.ai')).catch(() => {});
    }
  });
  return bot;
}

export async function runPolling(bot, svc, signal) {
  const log = svc.logger;
  await bot.init();
  svc.repo.setKv('bot_username', bot.botInfo.username);
  await bot.api.setMyCommands([{ command: 'start', description: '✨ привет / hi / 你好' }, { command: 'help', description: '📖 что я умею / what i can do' }, { command: 'settings', description: '⚙️ язык, память, реакции / settings' }, { command: 'memory', description: '🧠 что я помню / what i remember' }, { command: 'web', description: '🔎 поиск в интернете / web search' }, { command: 'music', description: '🎵 трек в лучшем качестве / fetch a track' }, { command: 'clear', description: '🧹 очистить контекст / clear context' }, { command: 'stats', description: '📊 статистика / stats' }, { command: 'about', description: '🌙 кто я / who i am' }]).catch((e) => log.warn(`setMyCommands: ${e.message}`));
  svc.repo.setKv('bot_id', bot.botInfo.id);
  log.info(`@${bot.botInfo.username} (id ${bot.botInfo.id}): long polling started`);
  let offset = Number(svc.repo.getKv('last_update_id') || 0) || 0;
  const seen = new LruSet(1000);
  const queues = new Map();
  const enqueue = (key, fn) => {
    const prev = queues.get(key) || Promise.resolve();
    const p = prev.then(fn).catch((e) => log.error(`update handler: ${e.message}`)).finally(() => { if (queues.get(key) === p) queues.delete(key); });
    queues.set(key, p);
    svc.track(p);
    return p;
  };
  let backoff = 1;
  while (!signal.aborted) {
    let updates;
    try {
      updates = await bot.api.getUpdates({ ...(offset ? { offset } : {}), timeout: svc.config.pollTimeout, limit: 100, allowed_updates: ['message', 'edited_message', 'callback_query', 'my_chat_member', 'guest_message', 'inline_query', 'chosen_inline_result', 'stopped_message_generation'] });
      backoff = 1;
    } catch (e) {
      if (signal.aborted) break;
      const msg = String(e.message || e);
      log.warn(`poll: ${msg.slice(0, 160)}; retry in ${backoff}s`);
      if (/409/.test(msg)) await sleep(3000);
      await sleep(Math.min(backoff, 30) * 1000);
      backoff = Math.min(backoff * 2, 30);
      continue;
    }
    for (const u of updates) {
      offset = Math.max(offset, u.update_id + 1);
      if (seen.has(u.update_id)) continue;
      seen.add(u.update_id);
      const key = u.message?.chat?.id ?? u.edited_message?.chat?.id ?? u.callback_query?.message?.chat?.id ?? u.my_chat_member?.chat?.id ?? 'global';
      enqueue(key, () => bot.handleUpdate(u));
    }
    if (updates.length) svc.repo.setKv('last_update_id', String(offset));
  }
  log.info(`polling stopped; draining ${svc.inflight} task(s)`);
  await Promise.allSettled([...queues.values()]);
}
