const { safeJsonParse, parseHeaders } = require('./util');

// 支持的 whistle 风格动作（对应 whistle 的 reqHeaders/resBody/replaceStatus/proxy 等协议）
const ACTIONS = [
  'mock',        // 直接返回 value 作为响应体，不访问网络
  'reqHeaders',  // value 为 key: value 文本，合并到请求头
  'reqBody',     // value 覆盖请求体
  'resHeaders',  // value 为 key: value 文本，合并到响应头
  'resBody',     // value 覆盖响应体
  'replaceStatus', // value 为数字，覆盖状态码
  'delay',       // value 为毫秒，发送前等待
  'proxy',       // value 为代理地址，如 http://127.0.0.1:8899
];

function matches(pattern, url) {
  if (!pattern) return true;
  const source = String(pattern).trim();
  if (!source) return true;
  try {
    if (source.includes('*')) {
      // 与 whistle 一致：模式匹配 URL 的一部分即可，不做首尾锚定
      const escaped = source.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      return new RegExp(escaped, 'i').test(url);
    }
    return url.toLowerCase().includes(source.toLowerCase());
  } catch {
    return false;
  }
}

function selectRules(rules, url) {
  return (rules || []).filter((r) => r.enabled !== false && matches(r.pattern, url));
}

function describe(rule) {
  return `${rule.action}${rule.pattern ? ` (${rule.pattern})` : ''}`;
}

// 返回 { request, applied, proxy, delay, mock }
function applyRequestRules(rules, request) {
  const matched = selectRules(rules, request.url);
  const ctx = { request: { ...request, headers: { ...(request.headers || {}) } }, applied: [], proxy: '', delay: 0, mock: null };

  for (const rule of matched) {
    if (!ACTIONS.includes(rule.action)) continue;
    ctx.applied.push(describe(rule));
    switch (rule.action) {
      case 'reqHeaders':
        Object.assign(ctx.request.headers, parseHeaders(rule.value));
        break;
      case 'reqBody':
        ctx.request.body = String(rule.value ?? '');
        break;
      case 'delay':
        ctx.delay += Math.min(Math.max(Number(rule.value) || 0, 0), 30000);
        break;
      case 'proxy':
        ctx.proxy = String(rule.value || '').trim();
        break;
      case 'mock':
        ctx.mock = {
          status: Number(safeJsonParse(String(rule.value || '{}'), {}).status) || 200,
          body: safeJsonParse(String(rule.value || '{}'), {}).body ?? String(rule.value ?? ''),
        };
        break;
      default:
        break;
    }
  }
  return ctx;
}

function applyResponseRules(rules, url, response) {
  const matched = selectRules(rules, url);
  const result = { ...response, headers: { ...(response.headers || {}) } };
  const applied = [];

  for (const rule of matched) {
    switch (rule.action) {
      case 'resHeaders':
        Object.assign(result.headers, parseHeaders(rule.value));
        applied.push(describe(rule));
        break;
      case 'resBody':
        result.body = String(rule.value ?? '');
        applied.push(describe(rule));
        break;
      case 'replaceStatus': {
        const code = Number(rule.value);
        if (Number.isInteger(code) && code >= 100 && code <= 599) {
          result.status = code;
          applied.push(describe(rule));
        }
        break;
      }
      default:
        break;
    }
  }
  return { response: result, applied };
}

module.exports = { ACTIONS, matches, selectRules, applyRequestRules, applyResponseRules };
