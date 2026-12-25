const path = require('path');

const root = path.join(__dirname, '..');

module.exports = {
  root,
  name: 'whistle-api',
  version: '1.0.0',
  host: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 8900),
  // 与 whistle 的 .whistle 数据目录同思路：所有状态落在 JSON 文件
  dataDir: process.env.DATA_DIR || path.join(root, 'data'),
  publicDir: path.join(root, 'biz', 'webui', 'htdocs'),
  requestTimeout: Number(process.env.REQUEST_TIMEOUT || 15000),
  maxBodySize: Number(process.env.MAX_BODY_SIZE || 2 * 1024 * 1024),
  maxHistory: 200,
  // 可选：默认把请求转发给 whistle（http://127.0.0.1:8899）用于抓包/改包
  whistleProxy: process.env.WHISTLE_PROXY || '',
};
