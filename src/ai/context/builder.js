import { estimateTokens } from '../../utils/text.js';

export function trimHistory(history, { maxMessages, maxTokens }) {
  const out = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0 && out.length < maxMessages; i--) {
    const h = history[i];
    const t = estimateTokens(h.content);
    if (out.length && used + t > maxTokens) break;
    used += t;
    out.unshift(h);
  }
  return out;
}

export function toApiMessages(history, { groupNames = false } = {}) {
  return history.map((h) => {
    const content = groupNames && h.role === 'user' && h.user_name ? `${h.user_name}: ${h.content}` : h.content;
    return { role: h.role, content };
  });
}
