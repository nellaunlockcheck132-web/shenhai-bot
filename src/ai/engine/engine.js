import { OpenAICompatible, AIError } from '../providers/openaiCompatible.js';
import { tinyPng } from '../../utils/image.js';

export const SEARCH_MARKER = /^\s*\[\[search:\s*([\s\S]{1,300}?)\s*\]\]/i;

export function parseSearchMarker(text) {
  const m = SEARCH_MARKER.exec(String(text || ''));
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

export class AIEngine {
  constructor({ config, logger, onUsage }) {
    this.cfg = config;
    this.log = logger;
    this.onUsage = onUsage || (() => {});
    const mk = (name, baseUrl, apiKey) => new OpenAICompatible({ name, baseUrl, apiKey, timeoutMs: config.aiTimeoutMs, maxRetries: config.aiMaxRetries, reasoningEffort: config.aiReasoningEffort, logger });
    this.primary = mk('primary', config.aiBaseUrl, config.aiApiKey);
    this.fallback = config.aiFallbackBaseUrl ? mk('fallback', config.aiFallbackBaseUrl, config.aiFallbackApiKey || config.aiApiKey) : null;
    this.stt = config.sttBaseUrl ? new OpenAICompatible({ name: 'stt', baseUrl: config.sttBaseUrl, apiKey: config.sttApiKey || config.aiApiKey, timeoutMs: 90000, maxRetries: 1, logger }) : null;
    this.probe = { at: 0, ok: false, error: null, models: [], fallbackModels: [], fallbackError: null, vision: {}, latencies: {} };
  }

  // reasoning_effort is model-specific: deepseek accepts "none", glm5.3-flash only low/high/max
  effortFor(model) {
    const c = this.cfg;
    if (!model || model === c.aiModel) return c.aiReasoningEffort;
    if (model === c.aiAuxModel) return c.aiAuxReasoningEffort;
    if (model === c.aiVisionModel) return c.aiVisionReasoningEffort;
    return '';
  }

  async runProbe({ force = false } = {}) {
    const p = this.probe;
    if (!force && p.at && p.ok && Date.now() - p.at < 3600e3) return p;
    p.at = Date.now();
    const t0 = Date.now();
    try { p.models = await this.primary.listModels(); p.ok = true; p.error = null; p.latencies.models = Date.now() - t0; }
    catch (e) { p.ok = false; p.error = e.message; this.log.warn(`probe: primary unreachable: ${e.message}`); }
    if (this.fallback) {
      try { p.fallbackModels = await this.fallback.listModels(); p.fallbackError = null; }
      catch (e) { p.fallbackError = e.message; }
    }
    p.vision = {};
    const candidates = [...new Set([this.cfg.aiModel, this.cfg.aiVisionModel, this.cfg.aiAuxModel].filter(Boolean))];
    if (p.ok) for (const m of candidates) p.vision[m] = await this.testVision(this.primary, m);
    if (this.fallback && !p.fallbackError) {
      const fm = this.cfg.aiFallbackModel || this.cfg.aiModel;
      p.vision[`fallback:${fm}`] = await this.testVision(this.fallback, fm);
    }
    const okVis = Object.entries(p.vision).filter(([, v]) => v).map(([k]) => k);
    this.log.info(`probe: primary ${p.ok ? `ok (${p.models.length} models)` : 'DOWN'}; vision: ${okVis.join(', ') || 'none'}`);
    return p;
  }

  async testVision(client, model) {
    try {
      const t = Date.now();
      const r = await client.chat({
        model,
        maxTokens: 900,
        reasoningEffort: this.effortFor(model),
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Name the two dominant colors in this image. Answer with two words only.' },
          { type: 'image_url', image_url: { url: tinyPng() } },
        ] }],
      });
      const good = r.content.trim().length > 0 && !/can(?:not|'t| ?not) (?:see|view|open)/i.test(r.content);
      this.log.debug(`vision test ${model}: ${good ? 'ok' : 'weak'} (${Date.now() - t}ms) ${JSON.stringify(r.content.slice(0, 40))}`);
      return good;
    } catch (e) {
      this.log.debug(`vision test ${model}: failed (${e.status || e.code || e.message})`);
      return false;
    }
  }

  visionModel() {
    const v = this.probe.vision || {};
    if (v[this.cfg.aiVisionModel] === false && v[this.cfg.aiModel]) return this.cfg.aiModel;
    return this.cfg.aiVisionModel || this.cfg.aiModel;
  }

  primaryVision() { return this.probe.vision?.[this.cfg.aiModel] !== false; }

  async complete(opts) {
    const { messages, model = this.cfg.aiModel, stream = false, onDelta, maxTokens = this.cfg.aiMaxTokens, temperature = this.cfg.aiTemperature, tools, toolChoice, signal, chatId, userId, reasoningEffort } = opts;
    const eff = reasoningEffort !== undefined ? reasoningEffort : this.effortFor(model);
    let res;
    try {
      res = await this.primary.chat({ model, messages, stream, onDelta, maxTokens, temperature, tools, toolChoice, signal, reasoningEffort: eff });
    } catch (e) {
      const clientError = e instanceof AIError && e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 408;
      if (!this.fallback || signal?.aborted || clientError) throw e;
      const fm = this.cfg.aiFallbackModel || model;
      this.log.warn(`primary failed (${e.status || e.code || e.name}: ${String(e.message).slice(0, 120)}); switching to fallback model ${fm}`);
      res = await this.fallback.chat({ model: fm, messages, stream, onDelta, maxTokens, temperature, tools, toolChoice, signal, reasoningEffort: this.effortFor(fm) });
      if (!res.model) res.model = fm;
    }
    this.onUsage({ model: res.model || model, usage: res.usage, chatId, userId });
    return res;
  }

  aux(opts) {
    const model = opts.model || this.cfg.aiAuxModel || this.cfg.aiModel;
    return this.complete({ ...opts, reasoningEffort: opts.reasoningEffort !== undefined ? opts.reasoningEffort : this.effortFor(model), model, maxTokens: opts.maxTokens ?? 600, temperature: opts.temperature ?? 0.3 });
  }

  async describeImages({ images, question, chatId, userId, model }) {
    const candidates = [...new Set([model, this.cfg.aiVisionModel, this.cfg.aiModel].filter(Boolean))];
    let lastErr;
    for (const m of candidates) {
      try {
        const r = await this.complete({
          model: m, chatId, userId, maxTokens: 900, temperature: 0.3, reasoningEffort: this.effortFor(m),
          messages: [{ role: 'user', content: [
            { type: 'text', text: question || 'Describe this image precisely: all visible text, UI elements, people, objects, numbers, mood. Be complete but compact.' },
            ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
          ] }],
        });
        if (r.content.trim()) { this.probe.vision[m] = true; return r.content; }
        lastErr = new Error(`empty description from ${m}`);
      } catch (e) { lastErr = e; this.probe.vision[m] = false; this.log.warn(`vision via ${m} failed: ${e.message}`); }
    }
    throw lastErr || new Error('no vision model');
  }
  async transcribe({ file, filename, language }) {
    if (!this.stt) throw new AIError('stt not configured', { code: 'stt_off' });
    return this.stt.transcribe({ file, filename, model: this.cfg.sttModel, language });
  }
}
