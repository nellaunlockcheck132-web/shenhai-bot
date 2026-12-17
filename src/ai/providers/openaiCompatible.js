export class AIError extends Error {
  constructor(message, { status = 0, code = '', retryable = false, cause } = {}) {
    super(message);
    this.name = 'AIError';
    this.status = status;
    this.code = String(code);
    this.retryable = retryable;
    if (cause) this.cause = cause;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fromChoice(j) {
  if (j && j.error && !j.choices) {
    const e = j.error;
    throw new AIError(typeof e === 'string' ? e : e.message || 'upstream error', { status: 200, code: e.code ?? e.type ?? '' });
  }
  const ch = j?.choices?.[0] || {};
  const m = ch.message || {};
  return { content: m.content || '', reasoning: m.reasoning_content || '', toolCalls: m.tool_calls || null, usage: j?.usage || null, finishReason: ch.finish_reason ?? null, model: j?.model || null };
}

function mergeToolCalls(acc, deltas) {
  for (const d of deltas || []) {
    const i = d.index ?? acc.length;
    const cur = acc[i] || (acc[i] = { id: '', type: 'function', function: { name: '', arguments: '' } });
    if (d.id) cur.id = d.id;
    if (d.function?.name) cur.function.name += d.function.name;
    if (d.function?.arguments) cur.function.arguments += d.function.arguments;
  }
}

async function readSSE(res, { onDelta, idleTimeoutMs, touch }) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const out = { content: '', reasoning: '', toolCalls: [], usage: null, finishReason: null, model: null };
  let buf = '';
  let idle = null;
  let idleHit = false;
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => { idleHit = true; reader.cancel().catch(() => {}); }, idleTimeoutMs); };
  arm();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      touch?.();
      arm();
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new AIError(j.error.message || 'upstream stream error', { status: 200, code: j.error.code ?? '' });
        if (j.model) out.model = j.model;
        if (j.usage) out.usage = j.usage;
        for (const c of j.choices || []) {
          const d = c.delta || {};
          if (d.content) { out.content += d.content; onDelta?.(d.content); }
          if (d.reasoning_content) out.reasoning += d.reasoning_content;
          if (d.tool_calls) mergeToolCalls(out.toolCalls, d.tool_calls);
          if (c.finish_reason) out.finishReason = c.finish_reason;
        }
      }
    }
  } finally {
    clearTimeout(idle);
  }
  if (idleHit) throw new AIError('idle timeout in stream', { code: 'timeout', retryable: true });
  return { ...out, toolCalls: out.toolCalls.length ? out.toolCalls : null };
}

export class OpenAICompatible {
  constructor({ baseUrl, apiKey = '-', timeoutMs = 120000, idleTimeoutMs = 90000, maxRetries = 2, name = 'primary', reasoningEffort = '', logger = console } = {}) {
    this.base = String(baseUrl).replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.idleTimeoutMs = idleTimeoutMs;
    this.maxRetries = maxRetries;
    this.name = name;
    this.reasoningEffort = reasoningEffort;
    this.log = logger;
  }

  headers(extra = {}) {
    return { authorization: `Bearer ${this.apiKey}`, ...extra };
  }

  async listModels() {
    const res = await fetch(`${this.base}/models`, { headers: this.headers(), signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw await this.toError(res);
    const j = await res.json();
    return (j.data || []).map((m) => m.id).filter(Boolean);
  }

  async toError(res) {
    const text = await res.text().catch(() => '');
    let j = null;
    try { j = JSON.parse(text); } catch {}
    const e = j?.error || (j?.message ? j : null);
    const msg = typeof e === 'string' ? e : e?.message || text.slice(0, 200) || `http ${res.status}`;
    const code = (typeof e === 'object' && e && (e.code ?? e.type)) || '';
    return new AIError(msg, { status: res.status, code: String(code), retryable: res.status === 429 || res.status === 408 || res.status >= 500 });
  }

  async chat({ model, messages, temperature, maxTokens, stream = false, tools, toolChoice, onDelta, signal, reasoningEffort }) {
    const eff = reasoningEffort !== undefined ? reasoningEffort : this.reasoningEffort;
    const body = {
      model,
      messages,
      stream,
      ...(stream ? { stream_options: { include_usage: true } } : {}),
      ...(eff && eff !== 'default' ? { reasoning_effort: eff } : {}),
      ...(temperature != null ? { temperature } : {}),
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      ...(tools?.length ? { tools, tool_choice: toolChoice } : {}),
    };
    let attempt = 0;
    for (;;) {
      try { return await this.once(body, { onDelta, signal }); }
      catch (e) {
        if (signal?.aborted) throw e;
        const retryable = e instanceof AIError ? e.retryable : ['TypeError', 'TimeoutError', 'Error'].includes(e?.name) && /^(fetch|timeout|network|abort)/i.test(e?.message || '');
        if (!retryable || attempt >= this.maxRetries) throw e;
        attempt++;
        const wait = 400 * 2 ** (attempt - 1) + Math.floor(Math.random() * 300);
        this.log.warn?.(`[${this.name}] ${e.status || e.code || e.name}: ${String(e.message).slice(0, 140)}; retry ${attempt}/${this.maxRetries} in ${wait}ms`);
        await sleep(wait);
      }
    }
  }

  async once(body, { onDelta, signal }) {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, this.timeoutMs);
    const touch = () => { clearTimeout(timer); timer.refresh(); };
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) ctrl.abort();
    try {
      const res = await fetch(`${this.base}/chat/completions`, {
        method: 'POST',
        headers: this.headers({ 'content-type': 'application/json' }),
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) throw await this.toError(res);
      if (!body.stream) return fromChoice(await res.json());
      return await readSSE(res, { onDelta, idleTimeoutMs: this.idleTimeoutMs, touch });
    } catch (e) {
      if (timedOut) throw new AIError('request timeout', { code: 'timeout', retryable: true, cause: e });
      if (e instanceof AIError) throw e;
      const net = e?.cause?.code || e?.code || '';
      throw new AIError(`network error: ${e?.message || e}`, { code: String(net || 'network'), retryable: true, cause: e });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async transcribe({ file, filename = 'audio.wav', model, language }) {
    const form = new FormData();
    form.append('model', model);
    if (language) form.append('language', language);
    form.append('response_format', 'json');
    form.append('file', new Blob([file]), filename);
    const res = await fetch(`${this.base}/audio/transcriptions`, { method: 'POST', headers: this.headers(), body: form, signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw await this.toError(res);
    const j = await res.json();
    return j.text || '';
  }
}
