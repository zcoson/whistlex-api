const express = require('express');
const bodyParser = require('body-parser');
const config = require('./config');
const storage = require('./storage');
const sender = require('./sender');
const rules = require('./rules');
const { uid, now, isValidUrl, createError, wrap, parseHeaders } = require('./util');

const router = express.Router();

// 前后端可独立部署，允许跨域；生产环境可收紧为具体来源
router.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
router.use(bodyParser.json({ limit: '2mb' }));

function findOr404(list, id) {
  const item = list.find((x) => x.id === id);
  if (!item) throw createError(404, 'NOT_FOUND', `资源不存在: ${id}`);
  return item;
}

function requireFields(body, fields) {
  for (const field of fields) {
    if (body[field] === undefined || body[field] === null || String(body[field]).trim() === '') {
      throw createError(400, 'MISSING_FIELD', `缺少必填字段: ${field}`);
    }
  }
}

function normalizeRequest(input) {
  const headers = input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)
    ? input.headers
    : parseHeaders(input.headers);
  return {
    method: String(input.method || 'GET').toUpperCase(),
    url: String(input.url || '').trim(),
    headers,
    body: typeof input.body === 'string' ? input.body : '',
  };
}

/* ------------------------------ 元信息 ------------------------------ */
router.get('/health', (req, res) => res.json({
  ok: true, name: config.name, version: config.version,
  dataDir: config.dataDir, whistleProxy: config.whistleProxy || null, time: now(),
}));

router.get('/config', (req, res) => res.json({
  requestTimeout: config.requestTimeout,
  maxBodySize: config.maxBodySize,
  maxHistory: config.maxHistory,
  whistleProxy: config.whistleProxy || null,
  actions: rules.ACTIONS,
}));

/* ------------------------------ 集合 ------------------------------ */
router.get('/collections', wrap(async (req, res) => {
  const list = await storage.read('collections');
  const requests = await storage.read('requests');
  res.json(list.map((c) => ({ ...c, requestCount: requests.filter((r) => r.collectionId === c.id).length })));
}));

router.post('/collections', wrap(async (req, res) => {
  requireFields(req.body, ['name']);
  const item = { id: uid(), name: String(req.body.name).trim(), description: String(req.body.description || ''), createdAt: now(), updatedAt: now() };
  await storage.update('collections', (list) => [...list, item]);
  res.status(201).json(item);
}));

router.put('/collections/:id', wrap(async (req, res) => {
  let updated;
  await storage.update('collections', (list) => {
    const item = findOr404(list, req.params.id);
    updated = { ...item, ...req.body, id: item.id, updatedAt: now() };
    return list.map((x) => (x.id === item.id ? updated : x));
  });
  res.json(updated);
}));

router.delete('/collections/:id', wrap(async (req, res) => {
  await storage.update('collections', (list) => list.filter((x) => x.id !== req.params.id));
  await storage.update('requests', (list) => list.filter((x) => x.collectionId !== req.params.id));
  res.json({ deleted: req.params.id });
}));

/* ------------------------------ 请求 ------------------------------ */
router.get('/requests', wrap(async (req, res) => {
  const list = await storage.read('requests');
  res.json(req.query.collectionId ? list.filter((x) => x.collectionId === req.query.collectionId) : list);
}));

router.post('/requests', wrap(async (req, res) => {
  requireFields(req.body, ['name', 'url', 'collectionId']);
  const collections = await storage.read('collections');
  findOr404(collections, req.body.collectionId);
  const item = {
    id: uid(), collectionId: req.body.collectionId, name: String(req.body.name).trim(),
    ...normalizeRequest(req.body), createdAt: now(), updatedAt: now(),
  };
  if (!isValidUrl(item.url)) throw createError(400, 'INVALID_URL', '仅支持 http:// 或 https:// 开头的合法 URL');
  await storage.update('requests', (list) => [...list, item]);
  res.status(201).json(item);
}));

router.put('/requests/:id', wrap(async (req, res) => {
  let updated;
  await storage.update('requests', (list) => {
    const item = findOr404(list, req.params.id);
    updated = { ...item, ...req.body, ...normalizeRequest({ ...item, ...req.body }), id: item.id, updatedAt: now() };
    if (!isValidUrl(updated.url)) throw createError(400, 'INVALID_URL', '非法 URL');
    return list.map((x) => (x.id === item.id ? updated : x));
  });
  res.json(updated);
}));

router.delete('/requests/:id', wrap(async (req, res) => {
  await storage.update('requests', (list) => list.filter((x) => x.id !== req.params.id));
  res.json({ deleted: req.params.id });
}));

router.post('/requests/:id/send', wrap(async (req, res) => {
  const item = findOr404(await storage.read('requests'), req.params.id);
  res.json(await sender.send(item));
}));

/* ------------------------------ 发送 / 历史 ------------------------------ */
router.post('/send', wrap(async (req, res) => {
  requireFields(req.body, ['url']);
  res.json(await sender.send(normalizeRequest(req.body)));
}));

router.get('/history', wrap(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, config.maxHistory);
  res.json((await storage.read('history')).slice(0, limit));
}));

router.delete('/history', wrap(async (req, res) => {
  await storage.update('history', () => []);
  res.json({ cleared: true });
}));

/* ------------------------------ 规则 ------------------------------ */
router.get('/rules', wrap(async (req, res) => res.json(await storage.read('rules'))));

router.post('/rules', wrap(async (req, res) => {
  requireFields(req.body, ['action']);
  if (!rules.ACTIONS.includes(req.body.action)) {
    throw createError(400, 'INVALID_ACTION', `不支持的动作，可选: ${rules.ACTIONS.join(', ')}`);
  }
  const item = {
    id: uid(), pattern: String(req.body.pattern || '').trim(), action: req.body.action,
    value: String(req.body.value ?? ''), enabled: req.body.enabled !== false, createdAt: now(),
  };
  await storage.update('rules', (list) => [...list, item]);
  res.status(201).json(item);
}));

router.put('/rules/:id', wrap(async (req, res) => {
  let updated;
  await storage.update('rules', (list) => {
    const item = findOr404(list, req.params.id);
    updated = { ...item, ...req.body, id: item.id };
    if (!rules.ACTIONS.includes(updated.action)) throw createError(400, 'INVALID_ACTION', '不支持的动作');
    return list.map((x) => (x.id === item.id ? updated : x));
  });
  res.json(updated);
}));

router.delete('/rules/:id', wrap(async (req, res) => {
  await storage.update('rules', (list) => list.filter((x) => x.id !== req.params.id));
  res.json({ deleted: req.params.id });
}));

/* ------------------------------ 导入 / 导出 ------------------------------ */
router.get('/export', wrap(async (req, res) => {
  const out = {};
  for (const name of storage.FILES) out[name] = await storage.read(name);
  res.set('Content-Disposition', 'attachment; filename="whistle-api-export.json"');
  res.json({ exportedAt: now(), ...out });
}));

router.post('/import', wrap(async (req, res) => {
  const payload = req.body || {};
  const imported = {};
  for (const name of storage.FILES) {
    if (Array.isArray(payload[name])) {
      await storage.write(name, payload[name]);
      imported[name] = payload[name].length;
    }
  }
  res.json({ imported });
}));

/* ------------------------------ 错误处理 ------------------------------ */
router.use((req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `接口不存在: ${req.method} ${req.path}` } });
});

router.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status === 500) console.error('[error]', err);
  res.status(status).json({
    error: {
      code: err.code || (status === 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST'),
      message: status === 500 ? '服务内部错误' : err.message,
    },
  });
});

module.exports = router;
