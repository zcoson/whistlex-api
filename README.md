# whistle-api · API 调试台

前后端分离的完整应用：集合与请求管理、HTTP 请求发送、响应/历史查看、whistle 风格抓包规则（请求改写、Mock、代理转发）。
技术栈与 whistle 保持一致：**Node.js（CommonJS）+ Express 4 + 原生 HTML/CSS/JS 前端 + JSON 文件存储**，零数据库、零前端构建。

## 技术选型

| 层 | 选择 | 理由 |
|---|---|---|
| 运行时 | Node.js ≥18.17（本机 22.x） | 与 whistle 一致；内置 `node:test` 做测试，无需额外测试框架 |
| 后端 | Express 4 + body-parser（CommonJS） | whistle 同款，路由/中间件模型一致，依赖极少 |
| 网络发送 | `undici` 的 `fetch` + `ProxyAgent` | 支持标准 HTTP 正向代理，可直接对接 `whistle:8899`；`AbortSignal.timeout` 控超时 |
| 前端 | 原生 HTML/CSS/ES5+ JS，无框架无打包 | 对应 whistle 的 `biz/webui/htdocs` 静态资源模式，`window.API_BASE` 可指向独立后端 |
| 存储 | `data/*.json` 文件 + 原子写 + 串行更新 | 对应 whistle 的 `.whistle` 数据目录；零外部服务，`DATA_DIR` 可切换位置 |
| 前后端契约 | 同源静态托管 + `/api` REST JSON；CORS 可选放开 | 代码分离、部署可分离；前端独立部署时设置 `API_BASE` 即可 |

## 目录结构

```
whistle-api/
├── package.json / .env.example / .gitignore / README.md
├── index.js                     # 入口：初始化存储、挂载 /api 与静态资源、优雅退出
├── lib/
│   ├── config.js                # 端口、数据目录、超时、响应体上限、whistle 代理
│   ├── util.js                  # id/时间、headers 文本解析、URL 校验、统一错误
│   ├── storage.js               # JSON 文件存储（原子写、内存缓存、串行 update）
│   ├── rules.js                 # whistle 风格规则引擎（匹配 + 请求/响应改写）
│   ├── sender.js                # 发送主链路：规则 → fetch/代理 → 响应 → 历史
│   └── router.js                # REST API 路由、参数校验、错误中间件
├── biz/webui/htdocs/            # 前端静态资源（对应 whistle 的 biz/webui/htdocs）
│   ├── index.html
│   ├── css/app.css
│   └── js/api.js                # 唯一后端访问层（API_BASE 可配置）
│   └── js/app.js                # 状态、渲染、事件委托
├── data/                        # 运行时生成 collections/requests/history/rules.json
└── test/smoke.test.js           # 规则引擎单测 + 启动服务的端到端测试
```

## API 契约

统一响应：成功直接返回 JSON；失败返回 `{ "error": { "code": "...", "message": "..." } }` + HTTP 4xx/5xx。

| 方法 | 路径 | 入参 / 出参 |
|---|---|---|
| GET | `/api/health` | → `{ok,name,version,dataDir,whistleProxy,time}` |
| GET | `/api/config` | → `{requestTimeout,maxBodySize,maxHistory,whistleProxy,actions}` |
| GET / POST | `/api/collections` | POST `{name, description?}` → 集合对象 |
| PUT / DELETE | `/api/collections/:id` | 更新 / 级联删除其下请求 |
| GET / POST | `/api/requests` | GET 支持 `?collectionId=`；POST `{name,collectionId,method,url,headers,body}` |
| PUT / DELETE | `/api/requests/:id` | 更新 / 删除 |
| POST | `/api/requests/:id/send` | 直接发送已保存请求 → 历史记录 |
| POST | `/api/send` | `{method,url,headers,body}` → 历史记录 |
| GET / DELETE | `/api/history` | `?limit=` / 清空 |
| GET / POST / PUT / DELETE | `/api/rules` | `{pattern,action,value,enabled}` |
| GET / POST | `/api/export` `/api/import` | 全量 JSON 导出 / 导入 |

发送结果结构：
```json
{
  "id": "uuid", "at": "ISO 时间",
  "request": {"method": "GET", "url": "...", "headers": {}, "body": ""},
  "response": {"status": 200, "statusText": "OK", "headers": {}, "body": "...", "size": 128, "duration": 35, "truncated": false},
  "appliedRules": ["reqHeaders (pattern)", "replaceStatus (pattern)"],
  "proxy": null, "error": null
}
```

规则动作（`action`）：`mock`、`reqHeaders`、`reqBody`、`resHeaders`、`resBody`、`replaceStatus`、`delay`、`proxy`。
`pattern` 支持子串匹配与 `*` 通配（不做首尾锚定）；`proxy` 可填 `http://127.0.0.1:8899` 把流量交给 whistle 抓包/改包。
`mock` 为**终止规则**：命中后直接返回，不访问网络、也不再应用 `resBody`/`replaceStatus` 等响应改写规则。

## 启动步骤

```bash
cd /Users/Zhangshun/Projects/github/whistlex/whistle-api
npm install

# 方式一：默认配置（127.0.0.1:8900）
npm start

# 方式二：使用 .env（Node 20+ 支持 --env-file）
cp .env.example .env
npm run start:env

# 开发热重载
npm run dev

# 测试
npm test
```

浏览器打开 `http://127.0.0.1:8900`。若要把请求交给 whistle 抓包：

```bash
WHISTLE_PROXY=http://127.0.0.1:8899 npm start
# 或在「规则」面板添加 action=proxy、value=http://127.0.0.1:8899 的规则
```
HTTPS 抓包需在 whistle 侧执行 `w2 ca` 安装根证书，本机 Node 侧信任该证书（或设置 `NODE_EXTRA_CA_CERTS`）。

## 验证步骤

```bash
curl http://127.0.0.1:8900/api/health
curl -X POST http://127.0.0.1:8900/api/collections -H 'Content-Type: application/json' -d '{"name":"demo"}'
curl -X POST http://127.0.0.1:8900/api/send -H 'Content-Type: application/json' \
  -d '{"method":"GET","url":"http://127.0.0.1:8900/api/health"}'
curl http://127.0.0.1:8900/api/history
npm test   # 期望：2 个测试通过（规则引擎 + 端到端）
```

## 关键取舍与已知限制

- **为什么不用 Vue/NestJS/Prisma**：明确要求与 whistle 同栈，因此选择 CommonJS + Express + 原生 JS；代价是没有类型系统与 ORM，靠 `node:test` 与契约表保障质量。
- **由后端代发请求**：避开浏览器 CORS 与同源限制，也让「代理转发到 whistle」成为可能；代价是后端成为出口，仅应监听本机或内网。
- **文件存储**：零依赖、易备份，原子写 + 串行更新避免并发覆盖；不适合多实例部署与高并发写入，需要时把 `storage.js` 换成数据库实现即可（接口不变）。
- **安全边界**：默认仅监听 `127.0.0.1`，CORS 默认 `*`（生产应通过 `CORS_ORIGIN` 收紧）；`mock`/`resBody`/`replaceStatus` 属于显式调试规则，无鉴权，禁止直接暴露公网。URL 仅允许 http/https，避免 SSRF 走 file/gopher 等协议，但仍可访问内网地址，属调试工具预期行为。
- **响应体上限** 2MB（可配 `MAX_BODY_SIZE`），超出会截断并标记 `truncated`；超时默认 15s。
- **规则引擎**是 whistle 协议的精简子集，未实现 whistle 的 `pipe`/`plugin`/`resScript` 等高级协议；WebSocket/SSE/MQTT 客户端不在本应用范围（由 whistle/Hoppscotch 承担）。
