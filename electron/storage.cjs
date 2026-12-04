const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const hash = text => text === null ? 'missing' : crypto.createHash('sha256').update(text).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

class ConflictError extends Error {
  constructor() { super('다른 곳에서 기록이 바뀌었어요. 다시 불러온 뒤 시도해 주세요.'); this.code = 'CONFLICT'; }
}

/**
 * records.json shared by the app and the local MCP server.
 * Writes are atomic (tmp + rename), keep one backup, run under a lock file,
 * and refuse to overwrite a file that changed since this store last read it.
 */
class Store {
  constructor(dir) {
    this.file = path.join(dir, 'records.json');
    this.lock = this.file + '.lock';
    this.queue = Promise.resolve();
    this.seen = null; // hash of the file this store last read or wrote; null = never read
  }

  async raw() {
    try { return await fs.readFile(this.file, 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }

  async read() {
    const text = await this.raw();
    if (text === null) { this.seen = hash(null); return []; }
    let items;
    try { items = JSON.parse(text); } catch { throw Error('저장 파일을 읽을 수 없습니다. 원본을 보존했습니다.'); }
    this.seen = hash(text);
    return items;
  }

  /** True when the file differs from what this store last saw. */
  async changedOutside() {
    return this.seen !== null && hash(await this.raw()) !== this.seen;
  }

  async withLock(fn) {
    await fs.mkdir(path.dirname(this.file), {recursive: true});
    for (let i = 0; ; i++) {
      try { const h = await fs.open(this.lock, 'wx', 0o600); await h.close(); break; }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        try { const s = await fs.stat(this.lock); if (Date.now() - s.mtimeMs > 10000) { await fs.rm(this.lock, {force: true}); continue; } } catch {}
        if (i > 100) throw Error('다른 곳에서 저장 중이에요. 잠시 뒤 다시 시도해 주세요.');
        await sleep(50);
      }
    }
    try { return await fn(); } finally { await fs.rm(this.lock, {force: true}); }
  }

  async put(items) {
    const current = await this.raw();
    if (this.seen !== null && hash(current) !== this.seen) throw new ConflictError();
    if (current !== null) await fs.writeFile(this.file + '.bak', current, {mode: 0o600});
    const text = JSON.stringify(items, null, 2);
    await fs.writeFile(this.file + '.tmp', text, {mode: 0o600});
    await fs.rename(this.file + '.tmp', this.file);
    this.seen = hash(text);
  }

  write(items) {
    const job = this.queue.then(() => this.withLock(() => this.put(items)));
    this.queue = job.catch(() => {});
    return job;
  }

  /** Read-modify-write under the lock; fn returns the next items or undefined for no change. */
  update(fn) {
    const job = this.queue.then(() => this.withLock(async () => {
      const items = await this.read();
      const next = await fn(items);
      if (next !== undefined) await this.put(next);
      return next;
    }));
    this.queue = job.catch(() => {});
    return job;
  }
}

module.exports = {Store, ConflictError};
