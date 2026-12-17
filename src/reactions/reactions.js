const RULES = [
  { emoji: '😂', words: ['😂', '🤣', '😆', '🤭', 'хах', 'ахах', 'хех', 'хд', 'хаха', '哈哈哈', '笑死', '太好笑', '笑不活'], re: /(?<![a-z])(lol+l?|lmao|rofl|lmfao|haha+|ha ha)(?![a-z])/i },
  { emoji: '❤️', words: ['❤', '💖', '💕', '💘', '😍', '🥰', 'спасибо', 'благодар', 'thanks', 'thank you', '谢谢', '多谢', '感激', '爱你'], re: /(?<![a-z])(ty|thx)(?![a-z])/i },
  { emoji: '🔥', words: ['🔥', '💪', '🤯', 'офиг', 'охрен', 'офонар', 'вау', 'wow', 'amazing', 'insane', 'legend', 'goated', '牛逼', '太强', '绝了', '厉害', '牛'], re: null },
  { emoji: '🤔', words: ['🤔', 'интересн', 'странн', 'хм', 'interesting', 'weird', 'curious', 'sus', '有意思', '奇怪'], re: /(?<![a-z])hmm+(?![a-z])/i },
  { emoji: '😭', words: ['😭', '😢', '💧', 'груст', 'печаль', 'расстр', 'не справил', 'crying', 'so sad', 'depressed', '难受', '难过', '呜呜'], re: null },
];

export const ALLOWED = new Set(['👍', '👎', '❤', '❤️', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬', '😢', '🎉', '🤩', '😂', '😞', '😍', '😎', '😡', '👋', '🤡', '🍯', '🤗', '🙏', '🫡', '🤭', '🫣', '😳', '🤥', '🤫', '😩', '😫', '😴', '💀', '☠️', '🤧', '🥵', '🥶', '😇', '😈', '👀', '🤝', '💪', '✨', '💯', '🌟', '⭐']);

export class ReactionEngine {
  constructor({ config, logger, engine }) {
    this.cfg = config;
    this.log = logger;
    this.engine = engine;
    this.perChat = new Map();
  }

  candidate(text) {
    const t = String(text || '').toLowerCase();
    if (!t.trim()) return null;
    for (const r of RULES) {
      if (r.words.some((w) => t.includes(w))) return r.emoji;
      if (r.re && r.re.test(t)) return r.emoji;
    }
    return null;
  }

  limited(chatId) {
    const t = Date.now();
    const arr = (this.perChat.get(chatId) || []).filter((x) => t - x < 60e3);
    if (arr.length >= 3) { this.perChat.set(chatId, arr); return true; }
    arr.push(t);
    this.perChat.set(chatId, arr);
    return false;
  }

  async decide({ text, chatId, isGroup, enabled = true, judge = this.cfg.reactionLlmJudge, userId }) {
    if (!this.cfg.reactionsEnabled || !isGroup || !enabled) return null;
    const t = String(text || '');
    if (t.length < 2) return null;
    const emoji = this.candidate(t);
    if (emoji) return Math.random() < this.cfg.reactionProbability ? emoji : null;
    if (judge && t.length >= 15 && Math.random() < 0.1 && this.engine) {
      try {
        const res = await this.engine.aux({
          chatId, userId, maxTokens: 8, temperature: 0,
          messages: [
            { role: 'system', content: `You pick one Telegram reaction for a chat message. Answer with exactly one emoji from this list or "-": ${[...ALLOWED].join(' ')}` },
            { role: 'user', content: t.slice(0, 500) },
          ],
        });
        const e = (res.content.match(/\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*/gu) || [])[0];
        if (e && ALLOWED.has(e)) return e;
      } catch {}
    }
    return null;
  }

  async react(ctx, emoji) {
    if (!emoji || !ctx.message) return false;
    try {
      await ctx.api.setMessageReaction(ctx.chat.id, ctx.message.message_id, [{ type: 'emoji', emoji }], { is_big: false });
      return true;
    } catch (e) {
      this.log.debug(`reaction failed in ${ctx.chat.id}: ${String(e.message).slice(0, 100)}`);
      return false;
    }
  }
}
