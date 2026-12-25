const { fetch, ProxyAgent } = require('undici');
const config = require('./config');
const storage = require('./storage');
const rules = require('./rules');
const { uid, now, isValidUrl, createError } = require('./util');

const agents = new Map();
function getAgent(proxy) {
  if (!agents.has(proxy)) agents.set(proxy, new ProxyAgent(proxy));
  return agents.get(proxy);
}

function sleep(ms) {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

// 分块读取，避免大响应体把内存打满
async function readBody(stream, limit) {
  if (!stream) return { body: '', size: 0, truncated: false };
  const chunks = [];
  let size = 0;
  let truncated = false;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) {
      chunks.push(chunk.subarray(0, Math.max(0, limit - (size - chunk.length))));
      truncated = true;
      break;
    }
    chunks.push(chunk);
  }
  return { body: Buffer.concat(chunks).toString('utf8'), size, truncated };
}

/**
 * 发送一次请求并落历史。
 * @param {{method?:string,url:string,headers?:object,body?:string}} raw
 * @returns {Promise<object>} 历史记录
 */
async function send(raw) {
  const request = {
    method: String(raw.method || 'GET').toUpperCase(),
    url: String(raw.url || '').trim(),
    headers: raw.headers && typeof raw.headers === 'object' ? { ...raw.headers } : {},
    body: typeof raw.body === 'string' ? raw.body : '',
  };

  if (!isValidUrl(request.url)) throw createError(400, 'INVALID_URL', '仅支持 http:// 或 https:// 开头的合法 URL');
  if (!/^[A-Z]+$/.test(request.method)) throw createError(400, 'INVALID_METHOD', '非法 HTTP 方法');

  const storedRules = await storage.read('rules');
  const ctx = rules.applyRequestRules(storedRules, request);
  const applied = [...ctx.applied];
  const started = Date.now();
  const at = now();
  let response = { status: 0, statusText: '', headers: {}, body: '', size: 0, truncated: false };
  let error = null;

  if (ctx.mock) {
    response = { ...response, status: ctx.mock.status, statusText: 'MOCK', body: String(ctx.mock.body), size: Buffer.byteLength(String(ctx.mock.body)) };
  } else {
    if (ctx.delay) await sleep(ctx.delay);
    const proxy = ctx.proxy || config.whistleProxy;
    try {
      const options = {
        method: ctx.request.method,
        headers: ctx.request.headers,
        signal: AbortSignal.timeout(config.requestTimeout),
      };
      if (!['GET', 'HEAD'].includes(ctx.request.method) && ctx.request.body) {
        options.body = ctx.request.body;
      }
      if (proxy) options.dispatcher = getAgent(proxy);

      const res = await fetch(ctx.request.url, options);
      const payload = await readBody(res.body, config.maxBodySize);
      response = {
        status: res.status,
        statusText: res.statusText,
        headers: Object.fromEntries(res.headers.entries()),
        body: payload.body,
        size: payload.size,
        truncated: payload.truncated,
      };
    } catch (err) {
      error = err.name === 'TimeoutError' || err.name === 'AbortError' ? '请求超时' : err.message || String(err);
      response = { ...response, statusText: 'NETWORK_FAIL', body: error };
    }
  }

  // mock 是终止规则：直接返回，不再应用其他响应改写规则
  if (!ctx.mock) {
    const after = rules.applyResponseRules(storedRules, request.url, response);
    response = after.response;
    applied.push(...after.applied);
  }

  const record = {
    id: uid(),
    at,
    request: ctx.request,
    response: { ...response, duration: Date.now() - started },
    appliedRules: applied,
    proxy: ctx.proxy || config.whistleProxy || null,
    error,
  };

  await storage.update('history', (list) => [record, ...list].slice(0, config.maxHistory));
  return record;
}

module.exports = { send, readBody };
