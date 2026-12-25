// 前后端分离：前端只依赖此模块与后端通信。
// 若前端独立部署到别的静态服务器，设置 window.API_BASE 指向后端地址即可。
window.API_BASE = window.API_BASE || localStorage.getItem('whistleApiBase') || '';

window.api = {
  async request(path, options = {}) {
    const res = await fetch(`${window.API_BASE}/api${path}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || `请求失败 (${res.status})`);
    }
    return data;
  },
  health: () => api.request('/health'),
  config: () => api.request('/config'),
  collections: () => api.request('/collections'),
  addCollection: (body) => api.request('/collections', { method: 'POST', body }),
  delCollection: (id) => api.request(`/collections/${id}`, { method: 'DELETE' }),
  requests: (collectionId) => api.request(`/requests${collectionId ? `?collectionId=${encodeURIComponent(collectionId)}` : ''}`),
  addRequest: (body) => api.request('/requests', { method: 'POST', body }),
  updateRequest: (id, body) => api.request(`/requests/${id}`, { method: 'PUT', body }),
  delRequest: (id) => api.request(`/requests/${id}`, { method: 'DELETE' }),
  sendRequest: (id) => api.request(`/requests/${id}/send`, { method: 'POST', body: {} }),
  send: (body) => api.request('/send', { method: 'POST', body }),
  history: () => api.request('/history'),
  clearHistory: () => api.request('/history', { method: 'DELETE' }),
  rules: () => api.request('/rules'),
  addRule: (body) => api.request('/rules', { method: 'POST', body }),
  updateRule: (id, body) => api.request(`/rules/${id}`, { method: 'PUT', body }),
  delRule: (id) => api.request(`/rules/${id}`, { method: 'DELETE' }),
  exportData: () => api.request('/export'),
  importData: (body) => api.request('/import', { method: 'POST', body }),
};
