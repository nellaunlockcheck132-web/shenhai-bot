const parseJson = (s, d) => {
  if (!s) return d;
  try { return JSON.parse(s); } catch { return d; }
};
const now = () => Date.now();
const num = (v) => (typeof v === 'bigint' ? Number(v) : v);

export class Repo {
  constructor(db) {
    this.db = db;
    const p = (sql) => db.prepare(sql);
    this.q = {
      kvGet: p('SELECT v FROM kv WHERE k = ?'),
      kvSet: p('INSERT INTO kv(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v'),
      userUpsert: p('INSERT INTO users(id, username, first_name, last_name, created_at, last_seen) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, last_name = excluded.last_name, last_seen = excluded.last_seen'),
      userGet: p('SELECT * FROM users WHERE id = ?'),
      userSettings: p('UPDATE users SET settings = ? WHERE id = ?'),
      userBlock: p('UPDATE users SET blocked = ? WHERE id = ?'),
      userLang: p('UPDATE users SET lang = ? WHERE id = ?'),
      chatUpsert: p('INSERT INTO chats(id, type, title, username, created_at, last_seen) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET type = excluded.type, title = excluded.title, username = excluded.username, last_seen = excluded.last_seen'),
      chatGet: p('SELECT * FROM chats WHERE id = ?'),
      chatSettings: p('UPDATE chats SET settings = ? WHERE id = ?'),
      msgAdd: p('INSERT INTO messages(chat_id, user_id, tg_message_id, role, content, user_name, meta, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)'),
      msgLast: p('SELECT * FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 1'),
      msgHistory: p('SELECT * FROM messages WHERE chat_id = ? AND id < ? ORDER BY id DESC LIMIT ?'),
      msgClear: p('DELETE FROM messages WHERE chat_id = ?'),
      msgPruneOld: p('DELETE FROM messages WHERE created_at < ?'),
      msgChatsOver: p('SELECT chat_id, COUNT(*) AS c FROM messages GROUP BY chat_id HAVING c > ?'),
      msgPruneChat: p('DELETE FROM messages WHERE chat_id = ? AND id NOT IN (SELECT id FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT ?)'),
      msgCountUser: p('SELECT COUNT(*) AS c FROM messages WHERE user_id = ? AND role = ?'),
      participants: p("SELECT user_name, MAX(id) AS m FROM messages WHERE chat_id = ? AND role = 'user' AND user_name IS NOT NULL GROUP BY user_name ORDER BY m DESC LIMIT ?"),
      memAdd: p('INSERT OR IGNORE INTO memories(user_id, chat_id, kind, content, created_at) VALUES(?, ?, ?, ?, ?)'),
      memUser: p('SELECT * FROM memories WHERE user_id = ? AND chat_id IS NULL ORDER BY id DESC LIMIT ?'),
      memChat: p('SELECT * FROM memories WHERE chat_id = ? ORDER BY id DESC LIMIT ?'),
      memDel: p('DELETE FROM memories WHERE id = ? AND user_id = ?'),
      memDelChat: p('DELETE FROM memories WHERE id = ? AND chat_id = ?'),
      memDelUser: p('DELETE FROM memories WHERE user_id = ?'),
      memPruneUser: p('DELETE FROM memories WHERE user_id = ? AND id NOT IN (SELECT id FROM memories WHERE user_id = ? ORDER BY id DESC LIMIT ?)'),
      statBump: p('INSERT INTO stats(day, chat_id, user_id, model, requests, prompt_tokens, completion_tokens) VALUES(?, ?, ?, ?, ?, ?, ?) ON CONFLICT(day, chat_id, user_id, model) DO UPDATE SET requests = requests + excluded.requests, prompt_tokens = prompt_tokens + excluded.prompt_tokens, completion_tokens = completion_tokens + excluded.completion_tokens'),
      statUsageUser: p('SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS t, COALESCE(SUM(requests), 0) AS r FROM stats WHERE day = ? AND user_id = ?'),
      statTotalUser: p('SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS t FROM stats WHERE user_id = ?'),
      statDay: p('SELECT COALESCE(SUM(requests), 0) AS r, COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS t FROM stats WHERE day = ?'),
      cntUsers: p('SELECT COUNT(*) AS c FROM users'),
      cntChats: p('SELECT COUNT(*) AS c FROM chats'),
      cntMsgs: p('SELECT COUNT(*) AS c FROM messages'),
    };
  }

  getKv(k) { const r = this.q.kvGet.get(k); return r ? r.v : null; }
  setKv(k, v) { this.q.kvSet.run(k, String(v)); }

  upsertUser(u) {
    const t = now();
    this.q.userUpsert.run(u.id, u.username ?? null, u.first_name ?? null, u.last_name ?? null, t, t);
  }
  getUser(id) {
    const r = this.q.userGet.get(id);
    return r ? { ...r, settings: parseJson(r.settings, {}) } : null;
  }
  setUserSettings(id, patch) {
    const u = this.getUser(id);
    this.q.userSettings.run(JSON.stringify({ ...(u?.settings || {}), ...patch }), id);
  }
  setBlocked(id, blocked) { this.q.userBlock.run(blocked ? 1 : 0, id); }
  setUserLang(id, lang) { if (lang) this.q.userLang.run(lang, id); }

  upsertChat(c) {
    const t = now();
    this.q.chatUpsert.run(c.id, c.type ?? null, c.title ?? null, c.username ?? null, t, t);
  }
  getChat(id) {
    const r = this.q.chatGet.get(id);
    return r ? { ...r, settings: parseJson(r.settings, {}) } : null;
  }
  setChatSettings(id, patch) {
    const c = this.getChat(id);
    this.q.chatSettings.run(JSON.stringify({ ...(c?.settings || {}), ...patch }), id);
  }

  addMessage({ chatId, userId = null, tgId = null, role, content, userName = null, meta = null }) {
    const r = this.q.msgAdd.run(chatId, userId, tgId, role, String(content ?? ''), userName, meta ? JSON.stringify(meta) : null, now());
    return num(r.lastInsertRowid);
  }
  lastMessageId(chatId) { return this.q.msgLast.get(chatId)?.id ?? 0; }
  getHistory(chatId, limit, beforeId = Number.MAX_SAFE_INTEGER) {
    return this.q.msgHistory.all(chatId, beforeId, limit).reverse();
  }
  clearChatHistory(chatId) { return num(this.q.msgClear.run(chatId).changes); }
  countUserMessages(userId) { return this.q.msgCountUser.get(userId, 'user').c; }

  pruneMessages(maxPerChat, keepDays) {
    const deleted = num(this.q.msgPruneOld.run(now() - keepDays * 86400e3).changes);
    for (const ch of this.q.msgChatsOver.all(maxPerChat)) this.q.msgPruneChat.run(ch.chat_id, ch.chat_id, maxPerChat);
    return deleted;
  }
  recentParticipants(chatId, n) { return this.q.participants.all(chatId, n).map((r) => r.user_name); }

  addMemory({ userId = null, chatId = null, kind = 'fact', content }) {
    return num(this.q.memAdd.run(userId, chatId, kind, String(content).trim(), now()).changes) > 0;
  }
  listMemories(userId, { chatId = null, limit = 50 } = {}) {
    if (chatId != null) return this.q.memChat.all(chatId, limit);
    return this.q.memUser.all(userId, limit);
  }
  deleteMemory(id, userId) { return num(this.q.memDel.run(id, userId).changes); }
  deleteGroupMemory(id, chatId) { return num(this.q.memDelChat.run(id, chatId).changes); }
  deleteAllMemories(userId) { return num(this.q.memDelUser.run(userId).changes); }
  pruneMemories(userId, keep) { this.q.memPruneUser.run(userId, userId, keep); }

  bumpStats({ day, chatId = 0, userId = 0, model = '', requests = 1, promptTokens = 0, completionTokens = 0 }) {
    this.q.statBump.run(day, chatId, userId, model, requests, promptTokens, completionTokens);
  }
  usageToday(userId) { const r = this.q.statUsageUser.get(todayStr(), userId); return { tokens: r.t, requests: r.r }; }
  totalTokensUser(userId) { return this.q.statTotalUser.get(userId).t; }
  statsToday() { return this.q.statDay.get(todayStr()); }
  counts() {
    return { users: this.q.cntUsers.get().c, chats: this.q.cntChats.get().c, messages: this.q.cntMsgs.get().c };
  }
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
