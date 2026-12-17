import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Semaphore } from '../utils/semaphore.js';
import { dataUrl } from '../utils/image.js';

const exec = promisify(execFile);

export class MediaService {
  constructor({ config, logger }) {
    this.cfg = config;
    this.log = logger;
    this.tempDir = config.tempDir;
    this.sem = new Semaphore(config.maxParallelTasks);
    this.maxBytes = config.maxMediaSizeMb * 1024 * 1024;
    fs.mkdirSync(this.tempDir, { recursive: true });
    // the distro ffmpeg may link against a newer openssl than the one installed; keep a private copy in runtime/
    const ossl = path.join(config.root, 'runtime', 'openssl4', 'usr', 'lib');
    this.env = { ...process.env };
    if (fs.existsSync(path.join(ossl, 'libcrypto.so.4'))) this.env.LD_LIBRARY_PATH = [ossl, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  }

  async run(cmd, args, { timeout = 180000, maxBuffer = 8 * 1024 * 1024 } = {}) {
    const { stdout, stderr } = await exec(cmd, args, { timeout, maxBuffer, env: this.env });
    return { stdout, stderr };
  }

  tmpDir(prefix = 'm') {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
    return d;
  }

  cleanupTemp(ttlMin = this.cfg.tempTtlMin) {
    const cutoff = Date.now() - ttlMin * 60e3;
    let removed = 0;
    for (const dir of [this.tempDir, os.tmpdir()]) {
      let names = [];
      try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!/^(tt-|m-|bot-)/.test(n)) continue;
        const p = path.join(dir, n);
        try {
          const st = fs.statSync(p);
          if (st.mtimeMs < cutoff) { fs.rmSync(p, { recursive: true, force: true }); removed++; }
        } catch {}
      }
    }
    return removed;
  }

  async probe(file) {
    const { stdout } = await this.run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    const j = JSON.parse(stdout);
    const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
    return { duration: Number(j.format?.duration || v.duration || 0), width: v.width || 0, height: v.height || 0, size: Number(j.format?.size || fs.statSync(file).size), mime: j.format?.format_name || '' };
  }

  async prepareImage(buffer, mime) {
    const okTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (okTypes.includes(mime) && buffer.length <= 3_500_000) return { mime, url: dataUrl(buffer, mime), bytes: buffer.length };
    const dir = this.tmpDir();
    const src = path.join(dir, 'in' + (mime === 'image/png' ? '.png' : '.img'));
    const out = path.join(dir, 'out.jpg');
    fs.writeFileSync(src, buffer);
    await this.run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', "scale='min(iw,1280)':-2", '-q:v', '4', '-frames:v', '1', out]);
    const jpg = fs.readFileSync(out);
    fs.rmSync(dir, { recursive: true, force: true });
    return { mime: 'image/jpeg', url: dataUrl(jpg, 'image/jpeg'), bytes: jpg.length };
  }

  async extractFrames(file, n = 4) {
    const info = await this.probe(file);
    const count = Math.max(1, Math.min(n, Math.floor(info.duration) || 1));
    const dir = this.tmpDir();
    const out = path.join(dir, 'f_%02d.jpg');
    const fps = info.duration > 0 ? count / info.duration : 1;
    await this.run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', `fps=${fps.toFixed(4)},scale='min(iw,768)':-2`, '-frames:v', String(count), out]);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).map((f) => path.join(dir, f));
    return { files, dir, info };
  }

  async extractAudio(file, maxSec = 600) {
    const dir = this.tmpDir();
    const out = path.join(dir, 'audio.wav');
    await this.run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-t', String(maxSec), out]);
    return { file: out, dir };
  }

  async downloadTikTok(url, { maxBytes = this.maxBytes } = {}) {
    return this.sem.run(async () => {
      const dir = this.tmpDir('tt-');
      const tmpl = path.join(dir, 'video.%(ext)s');
      const base = ['--no-warnings', '--no-progress', '--no-playlist', '--socket-timeout', '20', '--retries', '2', '--fragment-retries', '2', '--merge-output-format', 'mp4', '-o', tmpl, '--no-simulate', '-j'];
      const attempts = [
        [...base, '--max-filesize', `${Math.floor(maxBytes / 1048576)}M`, '-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b/w'],
        [...base, '-f', 'b[height<=480]/b/w'],
      ];
      let lastErr = '';
      for (const args of attempts) {
        let stdout = '';
        try {
          ({ stdout } = await this.run('yt-dlp', [...args, url], { timeout: 240000 }));
        } catch (e) {
          lastErr = String(e.stderr || e.message).split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 300);
          continue;
        }
        const line = stdout.trim().split('\n').pop() || '';
        let info = {};
        try { info = JSON.parse(line); } catch {}
        const file = info.requested_downloads?.find((d) => d.filepath)?.filepath || fs.readdirSync(dir).map((f) => path.join(dir, f)).find((p) => /\.(mp4|webm|mkv|mov)$/i.test(p));
        if (!file || !fs.existsSync(file)) { lastErr = 'no file produced'; continue; }
        const size = fs.statSync(file).size;
        if (size > maxBytes) { fs.rmSync(dir, { recursive: true, force: true }); lastErr = 'too_big'; continue; }
        return { file, size, title: info.title || info.description?.slice(0, 100) || '', uploader: info.uploader || info.creator || '', dir, duration: Number(info.duration || 0) };
      }
      fs.rmSync(dir, { recursive: true, force: true });
      throw Object.assign(new Error(lastErr || 'download failed'), { code: lastErr === 'too_big' ? 'too_big' : 'download' });
    });
  }
}
