// Sync bot.db with a private Hugging Face Dataset repo.
// Usage: node hf/sync-db.mjs restore | backup | loop
// Env: HF_TOKEN (write token), HF_DB_REPO (user/repo), HF_DB_FILE (default bot.db),
//      DATABASE_PATH (default /tmp/bot/data/bot.db)
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const TOKEN = process.env.HF_TOKEN || '';
const REPO = process.env.HF_DB_REPO || '';
const FILE = process.env.HF_DB_FILE || 'bot.db';
const DB = process.env.DATABASE_PATH || '/tmp/bot/data/bot.db';
const SYNC_DIR = '/tmp/bot/sync';
const INTERVAL_MS = Number(process.env.HF_DB_SYNC_MIN || 5) * 60 * 1000;

if (!TOKEN || !REPO) {
  console.log('[db-sync] HF_TOKEN or HF_DB_REPO not set, skipping');
  process.exit(0);
}

const auth = { Authorization: `Bearer ${TOKEN}` };

async function restore() {
  const url = `https://huggingface.co/api/datasets/${REPO}/resolve/main/${encodeURIComponent(FILE)}`;
  const res = await fetch(url, { headers: auth, redirect: 'follow' });
  if (res.status === 404) { console.log('[db-sync] no remote db yet, starting fresh'); return false; }
  if (!res.ok) throw new Error(`resolve HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error('remote db looks empty');
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(DB + ext); } catch {} }
  fs.writeFileSync(DB, buf);
  console.log(`[db-sync] restored ${FILE} (${buf.length} bytes) -> ${DB}`);
  return true;
}

async function backup() {
  if (!fs.existsSync(DB)) { console.log('[db-sync] local db missing, nothing to back up'); return false; }
  fs.mkdirSync(SYNC_DIR, { recursive: true });
  const snap = path.join(SYNC_DIR, 'snapshot.db');
  try { fs.unlinkSync(snap); } catch {}
  // consistent snapshot even with WAL
  const db = new DatabaseSync(DB);
  try { db.exec(`VACUUM INTO '${snap.replace(/'/g, "''")}'`); } finally { db.close(); }
  const buf = fs.readFileSync(snap);
  const ndjson =
    JSON.stringify({ key: 'header', value: { summary: `bot.db backup ${new Date().toISOString()}`, description: '' } }) + '\n' +
    JSON.stringify({ key: 'file', value: { content: buf.toString('base64'), path: FILE, encoding: 'base64' } }) + '\n';
  const res = await fetch(`https://huggingface.co/api/datasets/${REPO}/commit/main`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/x-ndjson' },
    body: ndjson,
  });
  if (!res.ok) throw new Error(`commit HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  console.log(`[db-sync] backed up ${FILE} (${buf.length} bytes)`);
  return true;
}

const mode = process.argv[2] || 'restore';
try {
  if (mode === 'restore') await restore();
  else if (mode === 'backup') await backup();
  else if (mode === 'loop') {
    await new Promise((r) => setTimeout(r, 60 * 1000));
    for (;;) {
      try { await backup(); } catch (e) { console.error('[db-sync] backup failed:', e.message); }
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
  } else { console.error('usage: sync-db.mjs restore|backup|loop'); process.exit(2); }
} catch (e) {
  console.error('[db-sync] error:', e.message);
  process.exit(mode === 'restore' ? 1 : 0);
}
