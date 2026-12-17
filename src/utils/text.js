const SECRET_RE = /(\b(password|passwd|пароль|секрет|secret|api[_-]?key|token|токен|ключ)\b\s*[:=]?\s*\S{4,})|(\bsk-[A-Za-z0-9_-]{10,})|(\bghp_[A-Za-z0-9]{20,})|(\b\d{8,10}:[A-Za-z0-9_-]{30,})|(\bAIza[0-9A-Za-z_-]{30,})/i;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const TIKTOK_RE = /https?:\/\/(?:www\.)?(?:[a-z]{2}\.)?(?:tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|douyin\.com)\/[^\s<>"')\]]+/i;

export function looksSecret(text) {
  return SECRET_RE.test(String(text || ''));
}

export function extractUrls(text) {
  return String(text || '').match(URL_RE) || [];
}

export function isTikTokUrl(url) {
  return TIKTOK_RE.test(String(url || ''));
}

export function truncate(s, n) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '...' : s;
}

export function cleanForTelegram(s) {
  let t = String(s ?? '');
  t = t.replace(/\[\[search:[^\]]*\]\]\s*/gi, '');
  t = t.replace(/\*\*(.+?)\*\*/gs, '$1').replace(/__(.+?)__/gs, '$1').replace(/`{1,3}([^`]+)`{1,3}/gs, '$1');
  t = t.replace(/\u2014/g, '-').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t;
}

export function splitMessage(text, max = 4000) {
  const t = String(text ?? '');
  if (t.length <= max) return t ? [t] : [''];
  const parts = [];
  let rest = t;
  while (rest.length > max) {
    let cut = -1;
    for (const sep of ['\n\n', '\n', '. ', ' ', ', ']) {
      const i = rest.lastIndexOf(sep, max);
      if (i > max * 0.4) { cut = i + sep.length; break; }
    }
    if (cut < 0) cut = max;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function estimateTokens(text) {
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  if (!s) return 0;
  const words = s.split(/\s+/).length;
  return Math.ceil(Math.max(words * 1.35, s.length / 3.2));
}

export function displayName(user) {
  if (!user) return 'user';
  return user.first_name || user.username || user.title || String(user.id || 'user');
}

export function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

export function fmtUptime(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const now = () => Date.now();
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
