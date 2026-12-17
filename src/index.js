import fs from 'node:fs';
import { loadConfig, describeConfig } from './core/config.js';
import { Logger } from './core/logger.js';
import { openDb, checkpoint } from './database/db.js';
import { Repo } from './database/repo.js';
import { AIEngine } from './ai/engine/engine.js';
import { Personality } from './personality/personality.js';
import { MemoryService } from './memory/memory.js';
import { SearchService, webResultsMessage } from './search/search.js';
import { MediaService } from './media/media.js';
import { ReactionEngine } from './reactions/reactions.js';
import { MusicService } from './music/index.js';
import { createBot, runPolling } from './bot/index.js';
import { today } from './utils/text.js';

const config = loadConfig();
const logger = new Logger({ level: config.logLevel, dir: config.logDir, stdout: config.logStdout, keepDays: config.logKeepDays, maxFileMb: config.logMaxFileMb });
const log = logger;
process.on('unhandledRejection', (e) => log.error(`unhandled rejection: ${e?.stack || e}`));
process.on('uncaughtException', (e) => log.error(`uncaught exception: ${e?.stack || e}`));

const db = openDb(config.dbPath);
const repo = new Repo(db);
const engine = new AIEngine({ config, logger: logger.child('ai'), onUsage: (u) => repo.bumpStats({ day: today(), chatId: u.chatId ?? 0, userId: u.userId ?? 0, model: u.model || '', requests: 1, promptTokens: u.usage?.prompt_tokens || 0, completionTokens: u.usage?.completion_tokens || 0 }) });
const personality = new Personality({ config, logger: logger.child('persona') });
const memory = new MemoryService({ repo, engine, config, logger: logger.child('memory') });
const search = new SearchService({ config, logger: logger.child('search'), engine });
const media = new MediaService({ config, logger: logger.child('media') });
const reactions = new ReactionEngine({ config, logger: logger.child('react'), engine });
const music = new MusicService({ config, logger: logger.child('music') });
const svc = { config, logger, repo, engine, personality, memory, search, media, reactions, music, webResultsMessage, startedAt: Date.now(), inflight: 0, aborts: new Map(), tasks: new Set(), track(p) { this.inflight++; this.tasks.add(p); p.finally(() => { this.inflight--; this.tasks.delete(p); }); } };

if (process.argv.includes('--setup')) {
  const api = (m, body) => fetch(`${config.telegramApiRoot}/bot${config.telegramBotToken}/${m}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}),
  }).then((r) => r.json());
  for (const body of [{ supports_guest_queries: true }, { supports_inline_queries: true, inline_query_placeholder: 'спроси меня', inline_feedback_share_denominator: 1 }]) {
    const r = await api('setMySettings', body);
    console.log(`setMySettings ${JSON.stringify(body)} -> ${r.ok ? 'ok' : JSON.stringify(r)}`);
  }
  const me = await api('getMe');
  console.log(`bot: @${me.result?.username} guest=${!!me.result?.supports_guest_queries} inline=${!!me.result?.supports_inline_queries} placeholder=${me.result?.inline_query_placeholder || 'none'}`);
  process.exit(me.result?.supports_guest_queries ? 0 : 1);
}

if (process.argv.includes('--check')) {
  console.log(describeConfig(config));
  const t = await engine.runProbe({ force: true });
  console.log(`probe: primary ${t.ok ? 'ok' : 'DOWN ' + t.error}; vision ${Object.entries(t.vision).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none'}`);
  const me = await fetch(`${config.telegramApiRoot}/bot${config.telegramBotToken}/getMe`).then((r) => r.json()).catch(() => null);
  console.log(`bot: ${me?.result?.username || 'unknown'} guest_mode=${me?.result?.supports_guest_queries ? 'on' : 'off (enable in BotFather -> Bot Settings -> Guest Mode)'}`);
  if (t.ok) {
    const r = await engine.complete({ messages: [{ role: 'user', content: 'say ok' }], maxTokens: 300 });
    console.log(`chat: ${JSON.stringify(r.content.slice(0, 40))} usage=${JSON.stringify(r.usage)}`);
  }
  const s = await search.search('openai news', { maxResults: 2 });
  console.log(`search: ${s.length} results via ${s[0]?.backend || 'none'}`);
  process.exit(t.ok ? 0 : 1);
}

if (config.missing.length) {
  log.error(`missing required config: ${config.missing.join(', ')}. edit ${config.envFile || '.env'}`);
  process.exit(2);
}
for (const d of [config.dataDir, config.tempDir]) fs.mkdirSync(d, { recursive: true });
log.info(`starting; pid ${process.pid}; node ${process.version}; ${describeConfig(config).split('\n')[1]}`);
media.cleanupTemp();
const cleanupTimer = setInterval(() => { media.cleanupTemp(); logger.cleanup(); memory.maintain(); checkpoint(db); }, 30 * 60 * 1000);
cleanupTimer.unref();

const { bot } = (() => ({ bot: createBot(svc) }))();
const shutdownCtrl = new AbortController();
let stopping = false;
async function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log.info(`${sig} received; shutting down (${svc.inflight} in flight)`);
  shutdownCtrl.abort();
  svc.responder.abortAll();
  const deadline = Date.now() + 8000;
  while (svc.inflight && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  try { checkpoint(db); db.close(); } catch {}
  log.info('bye');
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

try {
  await engine.runProbe();
  await runPolling(bot, svc, shutdownCtrl.signal);
} catch (e) {
  log.error(`fatal: ${e.stack || e}`);
  process.exit(/401|Unauthorized|409/.test(String(e.message)) ? 2 : 1);
}
if (!stopping) await shutdown('polling ended');
