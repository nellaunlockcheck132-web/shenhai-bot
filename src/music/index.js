import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Semaphore } from '../utils/semaphore.js';

const exec = promisify(execFile);
const UA = 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const LOSSY_BITRATE = 320;

const mb = (b) => Math.round((Number(b) || 0) / 1048576 * 10) / 10;
const fmtDur = (s) => {
  const t = Math.round(Number(s) || 0);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

export class MusicService {
  constructor({ config, logger }) {
    this.cfg = config;
    this.log = logger;
    this.tmp = config.tempDir;
    this.sem = new Semaphore(2);
    this.maxBytes = (config.musicMaxMb || 45) * 1048576;
    fs.mkdirSync(this.tmp, { recursive: true });
    this.deezerApi = null;
  }

  sources() {
    const out = [];
    if (this.cfg.deezerArl) out.push('deezer');
    if (this.cfg.slskdUrl) out.push('slskd');
    out.push('archive');
    if (this.cfg.jamendoClientId) out.push('jamendo');
    out.push('soundcloud');
    return out;
  }

  async run(cmd, args, { timeout = 180000, maxBuffer = 16 * 1024 * 1024 } = {}) {
    const { stdout } = await exec(cmd, args, { timeout, maxBuffer, env: this.cfg.ffmpegEnv || process.env });
    return stdout;
  }

  async probe(file) {
    try {
      const j = JSON.parse(await this.run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
      const s = (j.streams || []).find((x) => x.codec_type === 'audio') || {};
      const tags = j.format?.tags || {};
      return {
        codec: s.codec_name || '',
        bitrate: Number(s.bit_rate || j.format?.bit_rate || 0),
        sampleRate: Number(s.sample_rate || 0),
        bits: Number(s.bits_per_raw_sample || s.bits_per_sample || 0),
        channels: Number(s.channels || 0),
        duration: Number(j.format?.duration || s.duration || 0),
        title: tags.title || tags.TITLE || '',
        artist: tags.artist || tags.ARTIST || tags.album_artist || '',
        album: tags.album || tags.ALBUM || '',
        size: Number(j.format?.size || 0),
      };
    } catch (e) {
      return { codec: '', bitrate: 0, sampleRate: 0, bits: 0, duration: 0, size: fs.existsSync(file) ? fs.statSync(file).size : 0, error: e.message };
    }
  }

  qualityLabel(p = {}) {
    if (/flac|alac|wav|ape|pcm/i.test(p.codec)) return `${p.codec.replace(/^pcm_/i, 'PCM ').toUpperCase()}${p.bits ? ` ${p.bits}bit` : ''}/${Math.round(p.sampleRate / 1000) || '?'}kHz`;
    if (/mp3|aac|opus|vorbis/.test(p.codec)) return `${p.codec.toUpperCase()}${p.bitrate ? ` ${Math.round(p.bitrate / 1000)}kb/s` : ''}`;
    return p.codec || 'unknown';
  }

  async search(query, { limit = 6 } = {}) {
    const q = String(query || '').trim();
    if (!q) return [];
    const names = { archive: '_archiveSearch', slskd: '_slskdSearch', deezer: '_deezerSearch', jamendo: '_jamendoSearch', soundcloud: '_ytdlpSearch' };
    const jobs = this.sources().map((s) => this[names[s]](q, limit).catch((e) => { this.log.warn(`music ${s} search: ${String(e.message).slice(0, 120)}`); return []; }));
    const groups = await Promise.all(jobs);
    const flat = groups.flat();
    const score = (c) => (c.lossless ? 3 : 0) + (c.bitrate ? Math.min(c.bitrate / 1000, 400) / 400 : 0.5) + (c.free ? 0.2 : 0);
    return flat.sort((a, b) => score(b) - score(a)).slice(0, limit);
  }

  async resolve(candidate) {
    return this.sem.run(async () => {
      if (candidate.source === 'archive') return this._archiveFetch(candidate);
      if (candidate.source === 'slskd') return this._slskdFetch(candidate);
      if (candidate.source === 'deezer') return this._deezerFetch(candidate);
      if (candidate.source === 'jamendo') return this._jamendoFetch(candidate);
      if (candidate.source === 'soundcloud') return this._ytdlpFetch(candidate);
      throw new Error(`unknown source ${candidate.source}`);
    });
  }

  async _archiveSearch(q, limit) {
    const tokens = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length >= 2);
    const query = `mediatype:(audio) AND (${tokens.map((t) => `(title:(${t}) OR creator:(${t}))`).join(' AND ') || `title:(${q})`})`;
    const url = 'https://archive.org/advancedsearch.php?' + new URLSearchParams({
      q: query, rows: '8', page: '1', output: 'json',
    }).toString() + '&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=downloads';
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const docs = (await res.json()).response?.docs || [];
    const scored = docs.map((d) => {
      const hay = `${d.title || ''} ${Array.isArray(d.creator) ? d.creator.join(' ') : d.creator || ''}`.toLowerCase();
      const hits = tokens.filter((t) => hay.includes(t)).length;
      return { d, score: tokens.length ? hits / tokens.length : 0.5 };
    }).sort((a, b) => b.score - a.score);

    const out = [];
    for (const { d, score } of scored.slice(0, 4)) {
      if (score < 0.5) continue;
      try {
        const meta = await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) }).then((r) => r.json());
        const itemTitle = meta.metadata?.title || d.title || d.identifier;
        const itemArtist = (Array.isArray(meta.metadata?.creator) ? meta.metadata.creator[0] : meta.metadata?.creator) || (Array.isArray(d.creator) ? d.creator[0] : d.creator) || 'archive.org';
        const files = (meta.files || []).filter((f) => /\.(flac|mp3|ogg|m4a)$/i.test(f.name) && !/__(sample|thumb)/i.test(f.name) && !/spectrogram|waveform/i.test(f.name));
        const rank = (f) => {
          const base = path.basename(f.name).toLowerCase();
          const t = tokens.filter((x) => base.includes(x)).length;
          const small = Number(f.size) <= this.maxBytes ? 1 : 0;
          return t * 10 + small;
        };
        const sorted = files.slice().sort((a, b) => rank(b) - rank(a));
        const flac = sorted.find((f) => /\.flac$/i.test(f.name));
        const mp3 = sorted.find((f) => /\.mp3$/i.test(f.name) && Number(f.size) <= this.maxBytes);
        const pick = flac && Number(flac.size) <= this.maxBytes ? flac : mp3;
        if (!pick) continue;
        const trackName = (pick.title || path.basename(pick.name).replace(/\.[a-z0-9]+$/i, '')).replace(/^\d+[\s._-]+/, '').replace(/_/g, ' ').trim();
        const alt = mp3 && pick !== mp3
          ? `https://archive.org/download/${encodeURIComponent(d.identifier)}/${encodeURIComponent(mp3.name)}`
          : null;
        out.push({
          source: 'archive',
          id: `${d.identifier}/${pick.name}`,
          title: trackName.slice(0, 120),
          artist: itemArtist,
          album: itemTitle,
          duration: Number(pick.length) || 0,
          lossless: /\.flac$/i.test(pick.name),
          bitrate: /\.flac$/i.test(pick.name) ? 1411200 : 0,
          size: Number(pick.size) || 0,
          free: true,
          url: `https://archive.org/download/${encodeURIComponent(d.identifier)}/${encodeURIComponent(pick.name)}`,
          alt,
          page: `https://archive.org/details/${d.identifier}`,
        });
      } catch {}
    }
    return out;
  }

  async downloadTo(url, file, { timeout = 300000 } = {}) {
    const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > this.maxBytes) throw Object.assign(new Error('track too large'), { code: 'too_big' });
      chunks.push(Buffer.from(chunk));
    }
    fs.writeFileSync(file, Buffer.concat(chunks));
    return size;
  }

  async _archiveFetch(c) {
    const dir = fs.mkdtempSync(path.join(this.tmp, 'mu-'));
    const ext = path.extname(new URL(c.url).pathname) || '.mp3';
    const file = path.join(dir, `track${ext}`);
    try {
      await this.downloadTo(c.url, file);
    } catch (e) {
      if (c.alt) {
        this.log.warn(`archive flac failed (${e.message}), trying mp3`);
        const altFile = path.join(dir, 'track.mp3');
        await this.downloadTo(c.alt, altFile);
        const info = await this.probe(altFile);
        return { ...c, file: altFile, dir, info, lossless: false, title: info.title || c.title, artist: info.artist || c.artist };
      }
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
    const info = await this.probe(file);
    return { ...c, file, dir, info, title: info.title || c.title, artist: info.artist || c.artist };
  }

  async _ytdlpSearch(q, limit) {
    const out = await this.run('yt-dlp', ['--no-warnings', '--no-progress', '--flat-playlist', '-j', `scsearch${limit}:${q}`], { timeout: 90000 }).catch((e) => { throw new Error(String(e.stderr || e.message).split('\n').slice(-2).join(' ').slice(0, 160)); });
    return out.trim().split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean).map((j) => ({
      source: 'soundcloud',
      id: j.id || j.url,
      title: (j.title || '').slice(0, 120),
      artist: j.uploader || j.channel || '',
      album: '',
      duration: Number(j.duration) || 0,
      lossless: false,
      bitrate: 0,
      free: true,
      url: /^\d+$/.test(String(j.id || '')) ? `https://api.soundcloud.com/tracks/${j.id}` : (j.webpage_url || j.url || `https://soundcloud.com/${j.uploader || 'x'}/${j.id}`),
    }));
  }

  async _ytdlpFetch(c) {
    const dir = fs.mkdtempSync(path.join(this.tmp, 'mu-'));
    const out = path.join(dir, 'track.%(ext)s');
    let formatArgs = ['-x', '--audio-format', 'm4a', '--audio-quality', '0'];
    try {
      const info = JSON.parse(await this.run('yt-dlp', ['--no-warnings', '--no-progress', '-j', c.url], { timeout: 60000 }));
      const orig = (info.formats || []).find((f) => /^download/.test(String(f.format_id || '')) || (f.format_note && /original/i.test(f.format_note)));
      if (orig) {
        formatArgs = ['-f', String(orig.format_id)];
        this.log.info(`soundcloud original available (${orig.ext}), taking it instead of the 160k stream`);
      }
    } catch (e) {
      this.log.debug?.(`format probe failed: ${e.message}`);
    }
    await this.run('yt-dlp', [
      '--no-warnings', '--no-progress', '--socket-timeout', '20', '--retries', '2',
      ...formatArgs,
      '--max-filesize', `${this.cfg.musicMaxMb || 45}M`,
      '--ffmpeg-location', this.cfg.ffmpegDir || '/usr/bin',
      '-o', out, c.url,
    ], { timeout: 300000 }).catch((e) => {
      fs.rmSync(dir, { recursive: true, force: true });
      const detail = String(e.stderr || '').split('\n').filter((l) => /error|larger|unable|failed/i.test(l)).slice(-1)[0] || e.message;
      const tooBig = /file is larger than max-filesize|larger than max-filesize/i.test(String(e.stderr || ''));
      throw Object.assign(new Error(String(detail).slice(0, 200)), { code: tooBig ? 'too_big' : 'download' });
    });
    const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => /\.(m4a|mp3|opus|ogg|flac|wav|aiff|aif)$/i.test(f));
    if (!file) { fs.rmSync(dir, { recursive: true, force: true }); throw Object.assign(new Error('no audio produced'), { code: 'download' }); }
    const info = await this.probe(file);
    if (c.duration && info.duration && info.duration < c.duration * 0.6) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw Object.assign(new Error(`only a ${Math.round(info.duration)}s preview available`), { code: 'preview' });
    }
    if (info.size > this.maxBytes) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw Object.assign(new Error('track too large'), { code: 'too_big' });
    }
    return { ...c, file, dir, info, title: info.title || c.title, artist: info.artist || c.artist };
  }

  async _jamendoSearch(q, limit) {
    const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(this.cfg.jamendoClientId)}&format=json&limit=${limit}&search=${encodeURIComponent(q)}&audioformat=mp32&include=musicinfo`;
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`http ${res.status}`);
    const j = await res.json();
    if (j.headers?.status === 'failed') throw new Error(j.headers.error_message || 'jamendo error');
    return (j.results || []).map((r) => ({
      source: 'jamendo', id: String(r.id), title: r.name, artist: r.artist_name, album: r.album_name || '',
      duration: Number(r.duration) || 0, lossless: false, bitrate: LOSSY_BITRATE * 1000, free: true,
      url: r.audiodownload || r.audio, page: r.shareurl,
    })).filter((r) => r.url);
  }

  async _jamendoFetch(c) {
    const dir = fs.mkdtempSync(path.join(this.tmp, 'mu-'));
    const file = path.join(dir, 'track.mp3');
    const res = await fetch(c.url, { signal: AbortSignal.timeout(180000) });
    if (!res.ok) throw new Error(`jamendo download http ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const info = await this.probe(file);
    return { ...c, file, dir, info, title: info.title || c.title, artist: info.artist || c.artist };
  }

  async _deezerInit() {
    if (this.deezerApi) return this.deezerApi;
    const arl = this.cfg.deezerArl;
    if (!arl) throw new Error('deezer arl not configured');
    const res = await fetch('https://www.deezer.com/ajax/gw-light.php?api_version=1.0&api_token=null&method=deezer.getUserData&input=3&cid=1', {
      method: 'POST',
      headers: { cookie: `arl=${arl};`, 'user-agent': UA, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json();
    const token = j?.results?.checkForm;
    if (!token) throw new Error('deezer: no api token (arl expired?)');
    this.deezerApi = { token, cookies: `arl=${arl};`, user: j?.results?.USER?.USER_ID };
    return this.deezerApi;
  }

  async _deezerSearch(q, limit) {
    const api = await this._deezerInit();
    const res = await fetch(`https://www.deezer.com/ajax/gw-light.php?api_version=1.0&api_token=${encodeURIComponent(api.token)}&method=deezer.pageSearch&input=3&cid=1`, {
      method: 'POST',
      headers: { cookie: api.cookies, 'user-agent': UA, 'content-type': 'application/json' },
      body: JSON.stringify({ query: q, start: 0, nb: limit, suggest: false, artist_suggest: true, top_tracks: true }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await res.json();
    const rows = j?.results?.TRACK?.data || j?.results?.TOP_RESULT?.data || [];
    return rows.filter((r) => r.SNG_ID).slice(0, limit).map((r) => ({
      source: 'deezer', id: String(r.SNG_ID), title: r.SNG_TITLE, artist: r.ART_NAME, album: r.ALB_TITLE || '',
      duration: Number(r.DURATION) || 0, lossless: true, bitrate: 1411200, free: false,
      url: `https://www.deezer.com/track/${r.SNG_ID}`, page: `https://www.deezer.com/track/${r.SNG_ID}`,
      preview: r.MEDIA ? null : undefined,
    }));
  }

  async _deezerFetch(c) {
    const api = await this._deezerInit();
    const call = async (method, body) => {
      const res = await fetch(`https://www.deezer.com/ajax/gw-light.php?api_version=1.0&api_token=${encodeURIComponent(api.token)}&method=${method}&input=3&cid=1`, {
        method: 'POST', headers: { cookie: api.cookies, 'user-agent': UA, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
      });
      return res.json();
    };
    const info = await call('song.getData', { sng_id: c.id });
    if (info?.error?.length) throw new Error(`deezer: ${JSON.stringify(info.error).slice(0, 120)}`);
    const media = await call('song.getMedia', { sng_id: c.id, formats: [{ cipher: 'BF_CBC_STRIPE', format: 'FLAC' }, { cipher: 'BF_CBC_STRIPE', format: 'MP3_320' }, { cipher: 'BF_CBC_STRIPE', format: 'MP3_128' }] });
    const urls = media?.results?.data || [];
    if (!urls.length) throw Object.assign(new Error('deezer: no media url for this account (logging/plan issue)'), { code: 'no_media' });
    const best = urls.find((u) => /FLAC/i.test(u.format)) || urls[0];
    const dir = fs.mkdtempSync(path.join(this.tmp, 'mu-'));
    const file = path.join(dir, `track.${/FLAC/i.test(best.format) ? 'flac' : 'mp3'}`);
    const res = await fetch(best.media_url || best.mediaUrl, { headers: { 'user-agent': UA, cookie: api.cookies }, signal: AbortSignal.timeout(180000) });
    if (!res.ok) throw new Error(`deezer download http ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > this.maxBytes) { fs.rmSync(dir, { recursive: true, force: true }); throw Object.assign(new Error('track too large'), { code: 'too_big' }); }
    fs.writeFileSync(file, buf);
    const probe = await this.probe(file);
    const t = info?.results || {};
    return { ...c, file, dir, info: probe, title: t.SNG_TITLE || c.title, artist: t.ART_NAME || c.artist, album: t.ALB_TITLE || c.album };
  }

  _slskdHeaders() {
    const h = { 'content-type': 'application/json', 'user-agent': UA };
    if (this.cfg.slskdApiKey) h['x-api-key'] = this.cfg.slskdApiKey;
    else if (this.cfg.slskdUser) h.authorization = `Basic ${Buffer.from(`${this.cfg.slskdUser}:${this.cfg.slskdPass}`).toString('base64')}`;
    return h;
  }

  async _slskdSearch(q, limit) {
    const base = String(this.cfg.slskdUrl).replace(/\/+$/, '');
    const started = await fetch(`${base}/api/v0/searches`, {
      method: 'POST', headers: this._slskdHeaders(),
      body: JSON.stringify({ searchText: q, searchTimeout: 5000, responseLimit: 30, filterResponses: true }),
      signal: AbortSignal.timeout(20000),
    });
    if (!started.ok) throw new Error(`slskd http ${started.status}`);
    const { id } = await started.json();
    let state = null;
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await fetch(`${base}/api/v0/searches/${encodeURIComponent(id)}`, { headers: this._slskdHeaders(), signal: AbortSignal.timeout(20000) });
      state = await res.json();
      if (state?.isComplete) break;
    }
    const out = [];
    for (const resp of state?.responses || []) {
      for (const f of resp.files || []) {
        if (!/\.(flac|mp3|m4a|wav|ape|alac|ogg)$/i.test(f.filename)) continue;
        out.push({
          source: 'slskd', id: `${resp.username}|${f.filename}`, username: resp.username, filename: f.filename, size: Number(f.size) || 0,
          title: path.basename(f.filename).replace(/\.[a-z0-9]+$/i, '').slice(0, 120),
          artist: resp.username, album: path.basename(path.dirname(f.filename)) || '',
          duration: Number(f.length) || 0,
          lossless: /\.(flac|wav|ape|alac)$/i.test(f.filename),
          bitrate: Number(f.bitRate) ? Number(f.bitRate) * 1000 : 0,
          free: false,
          url: null,
          qualityHint: [f.bitDepth && `${f.bitDepth}bit`, f.sampleRate && `${Math.round(f.sampleRate / 1000)}kHz`].filter(Boolean).join('/'),
        });
      }
    }
    return out.sort((a, b) => (b.lossless ? 1 : 0) - (a.lossless ? 1 : 0) || (b.bitrate || 0) - (a.bitrate || 0)).slice(0, limit);
  }

  async _slskdFetch(c) {
    const base = String(this.cfg.slskdUrl).replace(/\/+$/, '');
    if (!this.cfg.slskdDownloadsDir) throw new Error('slskd downloads dir not configured');
    const res = await fetch(`${base}/api/v0/transfers/downloads/${encodeURIComponent(c.username)}`, {
      method: 'POST', headers: this._slskdHeaders(),
      body: JSON.stringify([{ filename: c.filename, size: c.size }]), signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`slskd queue http ${res.status}`);
    const local = path.join(this.cfg.slskdDownloadsDir, c.username, c.filename);
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      if (fs.existsSync(local) && fs.statSync(local).size >= c.size * 0.98) {
        const dir = fs.mkdtempSync(path.join(this.tmp, 'mu-'));
        const file = path.join(dir, path.basename(c.filename));
        fs.copyFileSync(local, file);
        const info = await this.probe(file);
        return { ...c, file, dir, info, title: info.title || c.title, artist: info.artist || c.artist };
      }
      const tr = await fetch(`${base}/api/v0/transfers/downloads/${encodeURIComponent(c.username)}`, { headers: this._slskdHeaders(), signal: AbortSignal.timeout(20000) }).then((r) => r.json()).catch(() => null);
      const rows = JSON.stringify(tr || {});
      if (/"state":"(Errored|Cancelled|Rejected|TimedOut)"/i.test(rows)) break;
    }
    throw Object.assign(new Error('slskd download timed out'), { code: 'download' });
  }

  cleanup(dir) {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }

  describe(c) {
    const dur = c.duration ? fmtDur(c.duration) : '';
    return `${c.lossless ? 'lossless' : 'lossy'} · ${c.source}${dur ? ` · ${dur}` : ''}${c.size ? ` · ${mb(c.size)} MB` : ''}`;
  }
}

export { fmtDur, mb };
