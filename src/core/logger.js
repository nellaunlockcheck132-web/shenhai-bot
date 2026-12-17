import fs from 'node:fs';
import path from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const pad = (n) => String(n).padStart(2, '0');

export function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export class Logger {
  constructor({ level = 'info', dir = null, stdout = true, keepDays = 7, maxFileMb = 10, tag = 'bot' } = {}) {
    this.levelNo = LEVELS[level] ?? LEVELS.info;
    this.dir = dir ? path.resolve(dir) : null;
    this.stdout = stdout;
    this.keepDays = keepDays;
    this.maxBytes = Math.max(1, maxFileMb) * 1024 * 1024;
    this.tag = tag;
    this.sink = { day: '', path: null, size: 0 };
    if (this.dir) {
      fs.mkdirSync(this.dir, { recursive: true });
      this._roll(new Date());
      this.cleanup();
    }
  }

  child(tag) {
    const c = new Logger({ level: Object.keys(LEVELS).find((k) => LEVELS[k] === this.levelNo), dir: this.dir, stdout: this.stdout, keepDays: this.keepDays, maxFileMb: this.maxBytes / 1024 / 1024, tag });
    c.sink = this.sink;
    return c;
  }

  _roll(now) {
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (day !== this.sink.day) {
      this.sink.day = day;
      this.sink.path = path.join(this.dir, `bot-${day}.log`);
      try { this.sink.size = fs.statSync(this.sink.path).size; } catch { this.sink.size = 0; }
    }
    if (this.sink.size > this.maxBytes) {
      const prev = `${this.sink.path}.1`;
      try { fs.renameSync(this.sink.path, prev); } catch {}
      this.sink.size = 0;
    }
  }

  _write(level, tag, msg, meta) {
    if (LEVELS[level] < this.levelNo) return;
    const now = new Date();
    let line = `${stamp(now)} ${level.toUpperCase().padEnd(5)} [${tag}] ${msg}`;
    if (meta !== undefined) {
      try { line += ` ${JSON.stringify(meta)}`; } catch { line += ` [unserializable meta]`; }
    }
    line = line.replace(/[\u2014]/g, '-');
    if (this.dir) {
      try {
        this._roll(now);
        fs.appendFileSync(this.sink.path, line + '\n');
        this.sink.size += Buffer.byteLength(line) + 1;
      } catch (e) {
        if (this.stdout) console.error(`logger write failed: ${e.message}`);
      }
    }
    if (this.stdout) {
      const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
      fn(line);
    }
  }

  debug(msg, meta) { this._write('debug', this.tag, msg, meta); }
  info(msg, meta) { this._write('info', this.tag, msg, meta); }
  warn(msg, meta) { this._write('warn', this.tag, msg, meta); }
  error(msg, meta) { this._write('error', this.tag, msg instanceof Error ? msg.stack || msg.message : msg, meta); }

  cleanup() {
    if (!this.dir) return 0;
    const cutoff = Date.now() - this.keepDays * 86400e3;
    let removed = 0;
    for (const f of fs.readdirSync(this.dir)) {
      if (!/^bot-.*\.log(\.\d+)?$/.test(f)) continue;
      const p = path.join(this.dir, f);
      try {
        const st = fs.statSync(p);
        if (st.mtimeMs < cutoff) { fs.unlinkSync(p); removed++; }
      } catch {}
    }
    return removed;
  }
}
