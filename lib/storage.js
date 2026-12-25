const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const config = require('./config');

// 与 whistle 的 rules / values / sessions 分文件存储一致
const FILES = ['collections', 'requests', 'history', 'rules'];
const DEFAULTS = { collections: [], requests: [], history: [], rules: [] };

class Storage {
  constructor(dir) {
    this.dir = dir;
    this.cache = {};
    this.queue = new Map();
  }

  file(name) {
    return path.join(this.dir, `${name}.json`);
  }

  assertName(name) {
    if (!FILES.includes(name)) throw new Error(`unknown store: ${name}`);
  }

  async init() {
    await fsp.mkdir(this.dir, { recursive: true });
    for (const name of FILES) {
      const file = this.file(name);
      if (!fs.existsSync(file)) {
        await this.write(name, DEFAULTS[name]);
      } else {
        const parsed = await fsp.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
        this.cache[name] = Array.isArray(parsed) ? parsed : DEFAULTS[name];
      }
    }
  }

  async read(name) {
    this.assertName(name);
    if (!this.cache[name]) {
      const parsed = await fsp.readFile(this.file(name), 'utf8').then(JSON.parse).catch(() => null);
      this.cache[name] = Array.isArray(parsed) ? parsed : DEFAULTS[name];
    }
    return this.cache[name];
  }

  // 原子写，避免进程退出时产生半截 JSON
  async write(name, data) {
    this.assertName(name);
    const tmp = `${this.file(name)}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, this.file(name));
    this.cache[name] = data;
    return data;
  }

  // 同一文件的读-改-写串行化，避免并发请求互相覆盖
  async update(name, fn) {
    const prev = this.queue.get(name) || Promise.resolve();
    const next = prev.then(async () => {
      const current = await this.read(name);
      const result = await fn(current);
      return this.write(name, result);
    });
    this.queue.set(name, next.catch(() => {}));
    return next;
  }
}

module.exports = new Storage(config.dataDir);
module.exports.FILES = FILES;
