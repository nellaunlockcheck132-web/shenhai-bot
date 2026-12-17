import { looksSecret } from '../utils/text.js';

const SYSTEM = (group) => `You extract durable facts from a chat for a memory system of an AI companion.
Rules:
- only non-trivial facts that will still matter in later conversations (name, city, job, family, pets, preferences, likes, dislikes, goals, recurring topics, boundaries).
- never extract secrets: passwords, tokens, api keys, phone numbers, addresses, passport data.
- write each fact in the user's language, third person, short (under 120 chars), generic enough to be useful later.
- max 5 facts about the user.${group ? ' plus up to 2 facts about the group itself (topic, rules, inside jokes) with kind "group".' : ''}
- if there is nothing worth remembering, return an empty list.
Output strictly JSON: {"facts":[{"kind":"fact|preference|note|group","text":"..."}]}`;

export class MemoryService {
  constructor({ repo, engine, config, logger }) {
    this.repo = repo;
    this.engine = engine;
    this.cfg = config;
    this.log = logger;
    this.extracting = new Set();
  }

  addMessage(m) { return this.repo.addMessage(m); }

  contextFor({ chatId, userId, chatType, beforeId }) {
    const isGroup = chatType !== 'private';
    const limit = isGroup ? this.cfg.groupContextMessages : this.cfg.maxContextMessages;
    const rows = this.repo.getHistory(chatId, limit, beforeId);
    const history = rows.map((r) => ({ role: r.role, content: r.content, user_name: r.user_name }));
    const userFacts = this.cfg.memoryEnabled && userId != null
      ? this.repo.listMemories(userId, { limit: this.cfg.memoryMaxPerUser }).map((m) => m.content)
      : [];
    const groupFacts = isGroup ? this.repo.listMemories(null, { chatId, limit: 20 }).map((m) => m.content) : [];
    const participants = isGroup ? this.repo.recentParticipants(chatId, 12) : [];
    return { history, userFacts, groupFacts, participants, isGroup };
  }

  countForExtraction(chatId, userId) {
    const key = `extract:${chatId}:${userId}`;
    const n = Number(this.repo.getKv(key) || 0) + 1;
    this.repo.setKv(key, String(n));
    return n;
  }

  async maybeExtract({ chatId, userId, chatType, lang }) {
    if (!this.cfg.memoryEnabled || userId == null) return;
    const user = this.repo.getUser(userId);
    if (user?.settings?.memory === false) return;
    const n = this.countForExtraction(chatId, userId);
    if (n < this.cfg.memoryExtractEvery) return;
    this.repo.setKv(`extract:${chatId}:${userId}`, '0');
    const key = `${chatId}:${userId}`;
    if (this.extracting.has(key)) return;
    this.extracting.add(key);
    try {
      await this.extract({ chatId, userId, chatType, lang });
    } finally {
      this.extracting.delete(key);
    }
  }

  async extract({ chatId, userId, chatType, lang }) {
    const isGroup = chatType !== 'private';
    const rows = this.repo.getHistory(chatId, 24).filter((r) => r.role === 'user' || r.role === 'assistant');
    if (rows.length < 4) return 0;
    const convo = rows.map((r) => `${r.role === 'user' ? r.user_name || 'user' : 'assistant'}: ${String(r.content).slice(0, 500)}`).join('\n');
    let facts = [];
    try {
      const res = await this.engine.aux({
        messages: [
          { role: 'system', content: SYSTEM(isGroup) },
          { role: 'user', content: `language hint: ${lang}\nconversation:\n${convo}` },
        ],
        maxTokens: 400,
        chatId,
        userId,
      });
      facts = parseFacts(res.content);
    } catch (e) {
      this.log.warn(`memory extraction failed: ${e.message}`);
      return 0;
    }
    let saved = 0;
    for (const f of facts) {
      if (!f.text || looksSecret(f.text) || f.text.length > 200) continue;
      if (f.kind === 'group') {
        if (isGroup && this.repo.addMemory({ userId: null, chatId, kind: 'group', content: f.text })) saved++;
      } else if (this.repo.addMemory({ userId, chatId: null, kind: f.kind || 'fact', content: f.text })) saved++;
    }
    this.repo.pruneMemories(userId, this.cfg.memoryMaxPerUser);
    this.log.info(`memory: saved ${saved} facts for user ${userId}${isGroup ? ` in chat ${chatId}` : ''}`);
    return saved;
  }

  maintain() {
    const del = this.repo.pruneMessages(this.cfg.historyMaxPerChat, this.cfg.historyKeepDays);
    if (del) this.log.info(`maintenance: pruned ${del} old messages`);
  }
}

export function parseFacts(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return [];
  try {
    const j = JSON.parse(s.slice(a, b + 1));
    const arr = Array.isArray(j.facts) ? j.facts : Array.isArray(j) ? j : [];
    return arr.map((f) => ({ kind: String(f.kind || 'fact').slice(0, 12), text: String(f.text || '').trim() })).filter((f) => f.text);
  } catch {
    return [];
  }
}
