const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const rules = require('../lib/rules');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

test('规则引擎：匹配、请求改写、响应改写', () => {
  const list = [
    { pattern: 'example.com/*', action: 'reqHeaders', value: 'X-Debug: 1', enabled: true },
    { pattern: 'example.com/*', action: 'delay', value: '0', enabled: true },
    { pattern: 'example.com/*', action: 'replaceStatus', value: '418', enabled: true },
    { pattern: 'other.com', action: 'resBody', value: 'nope', enabled: true },
  ];
  assert.equal(rules.matches('example.com/*', 'https://example.com/users/1'), true);
  assert.equal(rules.selectRules(list, 'https://example.com/users/1').length, 3);

  const ctx = rules.applyRequestRules(list, { method: 'GET', url: 'https://example.com/users/1', headers: {}, body: '' });
  assert.equal(ctx.request.headers['X-Debug'], '1');
  assert.equal(ctx.delay, 0);

  const after = rules.applyResponseRules(list, 'https://example.com/users/1', { status: 200, headers: {}, body: 'ok' });
  assert.equal(after.response.status, 418);
  assert.equal(after.response.body, 'ok');
});

test('API 端到端：健康检查 / CRUD / 发送 / 规则 / 导入导出', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whistle-api-test-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir },
    stdio: 'ignore',
  });

  const call = async (p, options = {}) => {
    const res = await fetch(`${base}/api${p}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try {
        const { status } = await call('/health');
        if (status === 200) { ready = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(ready, true, '服务应在 5 秒内启动');

    const target = `${base}/api/health`;
    const c = await call('/collections', { method: 'POST', body: { name: '演示集合' } });
    assert.equal(c.status, 201);

    const r = await call('/requests', { method: 'POST', body: {
      name: '健康检查', collectionId: c.data.id, method: 'GET', url: target, headers: {}, body: '',
    } });
    assert.equal(r.status, 201);
    assert.equal((await call('/requests')).data.length, 1);

    const s1 = await call('/send', { method: 'POST', body: { method: 'GET', url: target } });
    assert.equal(s1.data.response.status, 200);
    assert.match(s1.data.response.body, /"ok":true/);

    const rule = await call('/rules', { method: 'POST', body: { pattern: '/api/health', action: 'replaceStatus', value: '418' } });
    assert.equal(rule.status, 201);
    const s2 = await call('/requests/' + r.data.id + '/send', { method: 'POST', body: {} });
    assert.equal(s2.data.response.status, 418, 'replaceStatus 规则应生效');
    assert.ok(s2.data.appliedRules.includes('replaceStatus (/api/health)'));

    await call('/rules', { method: 'POST', body: { pattern: '/api/health', action: 'mock', value: '{"status":203,"body":"mocked"}' } });
    const s3 = await call('/send', { method: 'POST', body: { url: target } });
    assert.equal(s3.data.response.status, 203);
    assert.equal(s3.data.response.body, 'mocked');

    const hist = await call('/history');
    assert.ok(hist.data.length >= 3);
    const exported = await call('/export');
    assert.equal(exported.data.collections.length, 1);
    assert.equal(exported.data.rules.length, 2);

    const bad = await call('/send', { method: 'POST', body: { url: 'ftp://bad' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.error.code, 'INVALID_URL');
  } finally {
    child.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
