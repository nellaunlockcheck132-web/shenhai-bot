const ALLOWED_TAG = /^<\/?(?:b|strong|i|em|u|ins|del|s|strike|code|pre|sup|sub|mark|br|summary|details|figure|figcaption|cite|tg-spoiler|tg-emoji|tg-math|tg-math-block|tg-reference|a)(?:\s[^>]*)?\/?>$/i;

export function stripSearchMarker(s) {
  return String(s ?? '').replace(/^\s*\[\[search:[^\]]*\]\]\s*/i, '').replace(/\[\[search:[^\]]*\]\]\s*/gi, '');
}

export function escapeStrayHtml(s) {
  let out = '';
  let i = 0;
  const t = String(s);
  while (i < t.length) {
    const ch = t[i];
    if (ch === '<') {
      const close = t.indexOf('>', i);
      if (close > i && close - i < 120) {
        const tag = t.slice(i, close + 1);
        if (ALLOWED_TAG.test(tag)) { out += tag; i = close + 1; continue; }
      }
      out += '&lt;';
      i++;
      continue;
    }
    if (ch === '&') {
      const m = /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,10});/i.exec(t.slice(i));
      if (m) { out += m[0]; i += m[0].length; continue; }
      out += '&amp;';
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function balanceFences(s) {
  const fences = (s.match(/^```/gm) || []).length;
  if (fences % 2 === 1) return `${s}\n\`\`\``;
  return s;
}

export function toRichMarkdown(text, { limit = 32000 } = {}) {
  let t = stripSearchMarker(text);
  t = String(t).replace(/\r\n?/g, '\n');
  t = t.replace(/\u2014/g, '-').replace(/\u2013/g, '-');
  const parts = t.split(/(```[\s\S]*?```)/g);
  t = parts.map((p, i) => {
    if (i % 2 === 1) return p;
    let s = escapeStrayHtml(p);
    // give headings and dividers breathing room so rich messages render cleanly
    s = s.replace(/([^\n])\n(#{1,6} )/g, '$1\n\n$2');
    s = s.replace(/([^\n])\n(---{2,}[ \t]*)(?=\n)/g, '$1\n\n$2');
    return s;
  }).join('');
  t = t.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  t = balanceFences(t);
  if (t.length > limit) t = `${t.slice(0, limit - 20).trimEnd()}\n\n...`;
  return t;
}

export function richChunks(markdown, max = 30000) {
  if (markdown.length <= max) return [markdown];
  const out = [];
  let rest = markdown;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max);
    if (cut < max * 0.5) cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

export function looksStructured(text) {
  const t = String(text || '');
  return /^#{1,6} /m.test(t) || /^\s*[-*+] /m.test(t) || /^\s*\d+\. /m.test(t) || /```/.test(t) || /^\|.*\|/m.test(t) || /^> /m.test(t) || /\$[^$]+\$/.test(t) || /\*\*[^*]+\*\*/.test(t);
}
