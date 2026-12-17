import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const DEFAULTS = {
  TELEGRAM_BOT_TOKEN: '',
  OWNER_ID: '',
  TELEGRAM_API_ROOT: 'https://api.telegram.org',

  AI_API_KEY: '-',
  AI_BASE_URL: 'https://api.sarvam.ai/v2',
  AI_MODEL: 'deepseekv4.1-flash-1214',
  AI_AUX_MODEL: 'glm5.3-flash',
  AI_VISION_MODEL: 'glm5.3-flash',
  AI_REASONING_EFFORT: 'none',
  AI_AUX_REASONING_EFFORT: 'low',
  AI_VISION_REASONING_EFFORT: 'low',
  AI_FALLBACK_BASE_URL: '',
  AI_FALLBACK_API_KEY: '',
  AI_FALLBACK_MODEL: '',
  AI_TIMEOUT_MS: '120000',
  AI_MAX_RETRIES: '2',
  AI_MAX_TOKENS: '1024',
  AI_TEMPERATURE: '0.8',

  STT_BASE_URL: '',
  STT_API_KEY: '',
  STT_MODEL: 'whisper-1',

  WEB_SEARCH_API_KEY: '',
  WEB_SEARCH_BACKEND: 'auto',
  WEB_SEARCH_MAX_RESULTS: '5',
  TELEGRAM_BOT_TOKEN_FILE: '',
  AI_API_KEY_FILE: '',
  WEB_SEARCH_API_KEY_FILE: '',
  STT_API_KEY_FILE: '',
  AI_FALLBACK_API_KEY_FILE: '',

  DATABASE_PATH: './data/bot.db',
  TEMP_DIR: './temp',
  LOG_LEVEL: 'INFO',
  LOG_DIR: './logs',
  LOG_STDOUT: 'true',
  LOG_KEEP_DAYS: '7',
  LOG_MAX_FILE_MB: '10',

  MAX_CONTEXT_MESSAGES: '30',
  CONTEXT_TOKEN_BUDGET: '24000',
  MEMORY_ENABLED: 'true',
  MEMORY_EXTRACT_EVERY: '10',
  MEMORY_MAX_PER_USER: '60',
  HISTORY_MAX_PER_CHAT: '3000',
  HISTORY_KEEP_DAYS: '180',

  GROUP_REPLY_PROBABILITY: '0.03',
  GROUP_CONTEXT_MESSAGES: '24',
  REACTIONS_ENABLED: 'true',
  REACTION_PROBABILITY: '0.35',
  REACTION_LLM_JUDGE: 'false',

  MAX_PARALLEL_TASKS: '3',
  MAX_CONCURRENT_REPLIES: '3',
  MAX_MEDIA_SIZE_MB: '45',
  TEMP_TTL_MIN: '60',
  LIVE_EDIT: 'true',
  DRAFTS: 'true',
  RICH_MESSAGES: 'true',
  RATE_LIMIT_PER_MIN: '20',
  MAX_MESSAGE_CHARS: '8000',
  MAX_IMAGES: '4',
  DAILY_TOKEN_LIMIT_PER_USER: '400000',
  POLL_TIMEOUT: '50',

  MUSIC_MAX_MB: '45',
  JAMENDO_CLIENT_ID: '',
  DEEZER_ARL: '',
  SLSKD_URL: '',
  SLSKD_API_KEY: '',
  SLSKD_USER: '',
  SLSKD_PASS: '',
  SLSKD_DOWNLOADS_DIR: '',
  FFMPEG_DIR: '',
};

const NUM = new Set([
  'AI_TIMEOUT_MS', 'AI_MAX_RETRIES', 'AI_MAX_TOKENS', 'AI_TEMPERATURE', 'WEB_SEARCH_MAX_RESULTS',
  'LOG_KEEP_DAYS', 'LOG_MAX_FILE_MB', 'MAX_CONTEXT_MESSAGES', 'CONTEXT_TOKEN_BUDGET',
  'MEMORY_EXTRACT_EVERY', 'MEMORY_MAX_PER_USER', 'HISTORY_MAX_PER_CHAT', 'HISTORY_KEEP_DAYS',
  'GROUP_REPLY_PROBABILITY', 'GROUP_CONTEXT_MESSAGES', 'REACTION_PROBABILITY',
  'MAX_PARALLEL_TASKS', 'MAX_CONCURRENT_REPLIES', 'MAX_MEDIA_SIZE_MB', 'TEMP_TTL_MIN',
  'RATE_LIMIT_PER_MIN', 'MAX_MESSAGE_CHARS', 'MAX_IMAGES', 'DAILY_TOKEN_LIMIT_PER_USER', 'POLL_TIMEOUT',
]);
const BOOL = new Set(['MEMORY_ENABLED', 'REACTIONS_ENABLED', 'REACTION_LLM_JUDGE', 'LIVE_EDIT', 'LOG_STDOUT', 'DRAFTS', 'RICH_MESSAGES']);

const cam = (s) => s.toLowerCase().replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export const isFill = (v) => v === undefined || v === null || String(v).trim() === '' || /^FILL/i.test(String(v).trim());

export function parseDotenv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (v.length >= 2 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

export function loadConfig({ env = process.env, root = ROOT } = {}) {
  const files = [path.join(root, 'config', '.env'), path.join(root, '.env')];
  const merged = { ...DEFAULTS };
  for (const f of files) if (fs.existsSync(f)) Object.assign(merged, parseDotenv(fs.readFileSync(f, 'utf8')));
  for (const [k, v] of Object.entries(env)) if (k in DEFAULTS && v !== undefined && v !== '') merged[k] = v;

  const cfg = { root, envFile: files.find((f) => fs.existsSync(f)) || null, missing: [], raw: {} };
  for (const [k, d] of Object.entries(merged)) {
    let v = merged[k];
    if (NUM.has(k)) v = Number(v);
    else if (BOOL.has(k)) v = ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
    cfg.raw[k] = v;
    cfg[cam(k)] = v;
  }
  for (const key of ['telegramBotToken', 'aiApiKey', 'webSearchApiKey', 'sttApiKey', 'aiFallbackApiKey']) {
    const file = cfg[`${key}File`];
    if (isFill(cfg[key]) && !isFill(file)) {
      try {
        const raw = fs.readFileSync(path.resolve(root, String(file)), 'utf8').trim();
        let val = raw;
        if (file.endsWith('.json')) { const j = JSON.parse(raw); val = j.api_key ?? j.apiKey ?? j.key ?? j.token ?? ''; }
        cfg[key] = String(val).trim();
      } catch (e) {
        cfg.missing.push(`${key.toUpperCase()}_FILE (${e.code || e.message})`);
      }
    }
  }
  if (isFill(cfg.telegramBotToken)) cfg.missing.push('TELEGRAM_BOT_TOKEN');
  if (isFill(cfg.ownerId) || !/^\d+$/.test(String(cfg.ownerId))) cfg.missing.push('OWNER_ID');
  else cfg.ownerId = Number(cfg.ownerId);
  cfg.dbPath = path.resolve(root, cfg.databasePath);
  cfg.dataDir = path.dirname(cfg.dbPath);
  cfg.logDir = path.resolve(root, cfg.logDir);
  cfg.tempDir = path.resolve(root, cfg.tempDir);
  const localBin = path.join(root, 'runtime', 'bin');
  cfg.ffmpegDir = cfg.ffmpegDir || (fs.existsSync(path.join(localBin, 'ffmpeg')) ? localBin : ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin'].find((d) => fs.existsSync(path.join(d, 'ffmpeg'))) || '/usr/bin');
  cfg.ffmpegEnv = { ...process.env };
  const ossl = path.join(root, 'runtime', 'openssl4', 'usr', 'lib');
  if (fs.existsSync(path.join(ossl, 'libcrypto.so.4'))) cfg.ffmpegEnv.LD_LIBRARY_PATH = [ossl, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  cfg.ffmpegEnv.PATH = [cfg.ffmpegDir, process.env.PATH].filter(Boolean).join(':');
  return cfg;
}

export function describeConfig(cfg) {
  const mask = (s) => (s ? `${String(s).slice(0, 6)}...` : 'none');
  return [
    `token: ${mask(cfg.telegramBotToken)}  owner: ${cfg.ownerId || 'none'}`,
    `ai: ${cfg.aiBaseUrl} model=${cfg.aiModel} aux=${cfg.aiAuxModel} vision=${cfg.aiVisionModel} reasoning=${cfg.aiReasoningEffort || 'default'} fallback=${cfg.aiFallbackBaseUrl || 'off'}`,
    `stt: ${cfg.sttBaseUrl || 'off'}  search: ${cfg.webSearchApiKey ? 'tavily' : 'duckduckgo/searx'}  db: ${cfg.dbPath}`,
    `limits: ctx=${cfg.maxContextMessages} msgs/${cfg.contextTokenBudget} tok, max_tokens=${cfg.aiMaxTokens}, media=${cfg.maxMediaSizeMb}MB, live_edit=${cfg.liveEdit}`,
  ].join('\n');
}
