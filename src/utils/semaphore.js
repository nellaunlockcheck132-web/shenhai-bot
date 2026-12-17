export class Semaphore {
  constructor(n = 1) {
    this.n = Math.max(1, n);
    this.active = 0;
    this.queue = [];
  }
  get pending() { return this.queue.length; }
  async run(fn) {
    if (this.active >= this.n) await new Promise((resolve) => this.queue.push(resolve));
    this.active++;
    try { return await fn(); }
    finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export class RateWindow {
  constructor(limit, windowMs) {
    this.limit = limit; this.windowMs = windowMs; this.hits = new Map();
  }
  allow(key) {
    const t = Date.now();
    const arr = (this.hits.get(key) || []).filter((x) => t - x < this.windowMs);
    if (arr.length >= this.limit) { this.hits.set(key, arr); return false; }
    arr.push(t);
    this.hits.set(key, arr);
    if (this.hits.size > 5000) {
      for (const [k, v] of this.hits) if (!v.length || t - v[v.length - 1] > this.windowMs) this.hits.delete(k);
    }
    return true;
  }
}

export class LruSet {
  constructor(max = 1000) { this.max = max; this.set = new Set(); }
  has(k) { return this.set.has(k); }
  add(k) {
    if (this.set.has(k)) return;
    this.set.add(k);
    if (this.set.size > this.max) this.set.delete(this.set.values().next().value);
  }
}
