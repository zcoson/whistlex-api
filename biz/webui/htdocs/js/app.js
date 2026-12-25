const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const state = {
  collections: [], requests: [], rules: [], history: [], actions: [],
  sideTab: 'collections', reqTab: 'headers', resTab: 'body',
  current: { method: 'GET', url: '', headers: '', body: '' },
  response: null,
};

function toast(msg, isError = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function parseHeaderText(text) {
  const result = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf(':');
    if (i > 0) result[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return result;
}

function stringifyHeaders(headers) {
  return Object.entries(headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
}

function collectForm() {
  return {
    method: $('method').value,
    url: $('url').value.trim(),
    headers: parseHeaderText($('headers').value),
    body: $('body').value,
  };
}

async function loadAll() {
  try {
    const [health, cfg, collections, requests, rules, history] = await Promise.all([
      api.health(), api.config(), api.collections(), api.requests(), api.rules(), api.history(),
    ]);
    state.collections = collections;
    state.requests = requests;
    state.rules = rules;
    state.history = history;
    state.actions = cfg.actions || [];
    $('health').textContent = '服务正常';
    $('health').className = 'badge badge-ok';
    $('proxy-badge').textContent = health.whistleProxy ? `代理：${health.whistleProxy}` : '代理：未配置';
    renderSidebar();
  } catch (err) {
    $('health').textContent = '服务不可用';
    $('health').className = 'badge badge-bad';
    toast(err.message, true);
  }
}

function renderSidebar() {
  const body = $('side-body');
  document.querySelectorAll('#side-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.sideTab));
  if (state.sideTab === 'collections') body.innerHTML = renderCollections();
  else if (state.sideTab === 'rules') body.innerHTML = renderRules();
  else body.innerHTML = renderHistory();
}

function renderCollections() {
  let html = '<button class="btn btn-block" data-action="new-collection">+ 新建集合</button>';
  if (!state.collections.length) return html + '<div class="empty">暂无集合，先建一个吧</div>';
  for (const c of state.collections) {
    const list = state.requests.filter((r) => r.collectionId === c.id);
    html += `<div class="group-title"><span>${esc(c.name)} (${list.length})</span>
      <button class="del" data-action="del-collection" data-id="${esc(c.id)}" title="删除集合">×</button></div>`;
    if (!list.length) html += '<div class="empty" style="padding:6px">空集合</div>';
    for (const r of list) {
      const active = state.current.id === r.id ? ' active' : '';
      html += `<div class="item${active}" data-action="load-request" data-id="${esc(r.id)}">
        <span class="method">${esc(r.method)}</span><span class="grow">${esc(r.name)}</span>
        <button class="del" data-action="del-request" data-id="${esc(r.id)}">×</button></div>`;
    }
  }
  return html;
}

function renderRules() {
  const options = state.actions.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join('');
  let html = `<div class="rule-form">
    <input id="rule-pattern" placeholder="匹配 URL，支持 * 通配，如 api.example.com/users/*">
    <select id="rule-action">${options}</select>
    <textarea id="rule-value" placeholder="值：header 用 key: value 行文本；mock 用 JSON {status, body}；proxy 用 http://127.0.0.1:8899"></textarea>
    <button class="btn btn-primary" data-action="add-rule">+ 添加规则</button></div>`;
  if (!state.rules.length) return html + '<div class="empty">暂无规则</div>';
  for (const r of state.rules) {
    html += `<div class="rule-item${r.enabled ? '' : ' disabled'}">
      <div class="row"><code>${esc(r.action)}</code>
        <span><button class="btn btn-mini" data-action="toggle-rule" data-id="${esc(r.id)}">${r.enabled ? '停用' : '启用'}</button>
        <button class="btn btn-mini" data-action="del-rule" data-id="${esc(r.id)}">删除</button></span></div>
      <div class="value">匹配：${esc(r.pattern || '(全部)')}</div>
      <div class="value">值：${esc(r.value || '(空)')}</div></div>`;
  }
  return html;
}

function renderHistory() {
  let html = '<button class="btn btn-block" data-action="clear-history">清空历史</button>';
  if (!state.history.length) return html + '<div class="empty">暂无发送记录</div>';
  for (const h of state.history) {
    const color = h.response.status >= 400 || h.error ? 'var(--red)' : 'var(--green)';
    html += `<div class="history-item" data-action="load-history" data-id="${esc(h.id)}">
      <div class="line"><span class="method" style="color:${color}">${esc(h.response.status || 'ERR')}</span>
        <span class="grow">${esc(h.request.method)}</span><span>${esc(h.response.duration)}ms</span></div>
      <div class="url">${esc(h.request.url)}</div></div>`;
  }
  return html;
}

function renderEditor() {
  $('method').value = state.current.method || 'GET';
  $('url').value = state.current.url || '';
  $('headers').value = typeof state.current.headers === 'string'
    ? state.current.headers : stringifyHeaders(state.current.headers);
  $('body').value = state.current.body || '';
}

function renderResponse() {
  const r = state.response;
  $('meta').textContent = r
    ? `状态 ${r.response.status} ${r.response.statusText || ''} · ${r.response.duration}ms · ${r.response.size}B${r.proxy ? ` · 代理 ${r.proxy}` : ''}`
    : '';
  document.querySelectorAll('#res-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.resTab === state.resTab));
  if (!r) { $('response-body').textContent = '尚未发送请求'; return; }
  if (state.resTab === 'headers') $('response-body').textContent = stringifyHeaders(r.response.headers) || '(无响应头)';
  else if (state.resTab === 'rules') $('response-body').textContent = r.appliedRules?.length ? r.appliedRules.join('\n') : '(未命中任何规则)';
  else $('response-body').textContent = r.response.body || '(空响应体)';
}

async function doSend() {
  const payload = collectForm();
  if (!payload.url) return toast('请填写 URL', true);
  const btn = $('send');
  btn.disabled = true; btn.textContent = '发送中…';
  try {
    state.response = await api.send(payload);
    state.resTab = 'body';
    renderResponse();
    state.history = await api.history();
    renderSidebar();
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false; btn.textContent = '发送';
  }
}

async function doSave() {
  if (!state.collections.length) return toast('请先新建集合', true);
  const name = $('save-name').value.trim();
  if (!name) return toast('请填写请求名称', true);
  const payload = { ...collectForm(), name, collectionId: $('save-collection').value };
  try {
    if (state.current.id) await api.updateRequest(state.current.id, payload);
    else await api.addRequest(payload);
    $('save-box').classList.add('hidden');
    toast('已保存');
    await loadAll();
  } catch (err) { toast(err.message, true); }
}

function openSaveBox() {
  if (!state.collections.length) return toast('请先新建集合', true);
  $('save-box').classList.remove('hidden');
  $('save-name').value = state.current.name || '';
  $('save-collection').innerHTML = state.collections.map((c) =>
    `<option value="${esc(c.id)}"${c.id === state.current.collectionId ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
}

// 事件委托：侧栏与面板内的所有 data-action 统一处理
document.addEventListener('click', async (e) => {
  const tab = e.target.closest('#side-tabs .tab');
  if (tab) { state.sideTab = tab.dataset.tab; return renderSidebar(); }
  const rtab = e.target.closest('#req-tabs .tab');
  if (rtab) {
    state.reqTab = rtab.dataset.reqTab;
    document.querySelectorAll('#req-tabs .tab').forEach((t) => t.classList.toggle('active', t === rtab));
    $('headers').classList.toggle('hidden', state.reqTab !== 'headers');
    $('body').classList.toggle('hidden', state.reqTab !== 'body');
    return;
  }
  const restab = e.target.closest('#res-tabs .tab');
  if (restab) { state.resTab = restab.dataset.resTab; return renderResponse(); }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, id } = el.dataset;
  try {
    switch (action) {
      case 'new-collection': {
        const name = prompt('集合名称');
        if (!name) return;
        await api.addCollection({ name });
        await loadAll();
        break;
      }
      case 'del-collection':
        if (confirm('删除集合及其下所有请求？')) { await api.delCollection(id); await loadAll(); }
        break;
      case 'load-request': {
        const item = state.requests.find((r) => r.id === id);
        if (item) { state.current = { ...item }; renderEditor(); renderSidebar(); }
        break;
      }
      case 'del-request':
        e.stopPropagation();
        if (confirm('删除该请求？')) {
          await api.delRequest(id);
          if (state.current.id === id) state.current = { method: 'GET', url: '', headers: '', body: '' };
          await loadAll();
        }
        break;
      case 'add-rule':
        await api.addRule({ pattern: $('rule-pattern').value, action: $('rule-action').value, value: $('rule-value').value });
        await loadAll();
        toast('规则已添加');
        break;
      case 'toggle-rule': {
        const rule = state.rules.find((r) => r.id === id);
        await api.updateRule(id, { enabled: !rule.enabled });
        await loadAll();
        break;
      }
      case 'del-rule': await api.delRule(id); await loadAll(); break;
      case 'clear-history': if (confirm('清空全部历史？')) { await api.clearHistory(); await loadAll(); } break;
      case 'load-history': {
        state.response = state.history.find((h) => h.id === id) || null;
        renderResponse();
        break;
      }
      default: break;
    }
  } catch (err) { toast(err.message, true); }
});

$('send').addEventListener('click', doSend);
$('save').addEventListener('click', openSaveBox);
$('save-confirm').addEventListener('click', doSave);
$('save-cancel').addEventListener('click', () => $('save-box').classList.add('hidden'));
$('copy-response').addEventListener('click', async () => {
  if (!state.response) return;
  await navigator.clipboard.writeText($('response-body').textContent);
  toast('已复制');
});
$('url').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSend(); });

renderEditor();
renderResponse();
loadAll();
