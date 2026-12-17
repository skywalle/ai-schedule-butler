# AI日程大管家

自然语言录入的全栈待办清单 + 日程管理工具，中文界面。它提供八个视图：动态、操作日志、规划页、四象限看板、双模式清单、月历、进度统计、人员管理；还内置番茄钟与节假日标注。数据落在服务端 MariaDB，浏览器 localStorage 只作离线缓存。任何设备打开同一地址，看到的是同一份清单。

同时内置 MCP 服务，让 AI 助手可以直接帮你管理待办。

## 功能特性

- **自然语言录入**：一行字解析四象限（重要 × 紧急）、状态、日期（今天/明天/后天/下周/月日）、多个关键字（`#标签`，英文统一转大写避免拆成两个标签）。例如：`明天 交周报 重要`、`#NEO 3月5日 提审 紧急`
- **规划页**：左列逾期（定宽 266px）保持不变，右侧今天起 7 天上下排列，每天一条横向行（左侧日期与添加按钮，右侧任务卡片横排）；支持跨天拖拽改期与行内拖拽排序
- **四象限看板**：艾森豪威尔矩阵，象限与列名可重命名
- **三列看板**：待完成 / 进行中 / 已完成，支持拖拽排序（pointer events，移动端可用）
- **分桶清单**：逾期 / 今天 / 明天 / 以后 / 没排期 / 已完成，支持筛选与四种排序
- **月历视图**：总览与改期，标注放假日与调休日（内置国务院放假安排数据）
- **动态**：未完成事项流按到期日排序，逾期自动靠前；「@我的」只列与我相关的未完成事项，完成的进下方已完成清单，「我提交的」单独一页，已完成清单可一键取消完成；右栏补记卡回车即建已完成，保留日期与执行人便于连续补记；备注预览与留言线程，任务面板也能就地回复
- **番茄钟**：25 分钟专注、5 分钟休息、每 4 个一轮长休；会话随整状态同步，刷新与换标签页可续跑；卡片内嵌与悬浮坞两种形态
- **进度统计**：四项计数、近 7 天柱图、18 周完成热力格
- **团队管理**：部门与员工的增删改，任务面板可指派部门、执行员工与提交员工；员工可自助绑定群晖 SSO 用户名，部门员工仅管理员可改
- **用户角色**：首个登录者自动成为管理员，可任免其他用户角色；普通用户只管待办
- **实时同步**：SSE 广播状态变更，多标签页与多端即时一致；SSE 不可用时 20 秒轮询与切回前台兜底；MCP 写入同样触发广播
- **操作日志**：新建、改期、改指派、番茄、留言等动作全留痕，MCP 操作单独标记，日志页可查可筛
- **地址栏路由**：八个视图各占一条 `/<id>` 路径（如 `/feed`、`/board`），默认首页为动态 `/feed`；刷新保持、直达链接、前进后退均可用
- **任务附件**：任务详情支持上传图片与常用文档（PDF、Office、文本、ZIP，单个默认 ≤ 20MB），也可直接粘贴截图；图片显示缩略图并可点击放大预览，文档点击即可按原文件名下载；文件存服务端磁盘，不撑大整包状态
- **导出**：CSV 导出、Canvas 生成的完成海报
- **明暗双主题**：暖白纸底 + 墨绿强调色，深色为暖黑，默认跟随系统
- **MCP 接入**：AI 助手通过 MCP 协议直接读写待办

## 技术栈

| 层 | 选型 | 版本 |
| --- | --- | --- |
| 前端框架 | React | 19 |
| 构建工具 | Vite | 7 |
| 开发语言 | TypeScript（前端 + 后端，ESM） | 5.9 |
| 运行环境 | Node.js（原生类型擦除运行后端） | 22.18+ |
| 后端框架 | Fastify | 5 |
| 数据库驱动 | mysql2/promise | 3 |
| 数据库 | MariaDB（MySQL 协议） | 11 |
| 时区处理 | luxon（锁死 Asia/Shanghai） | 3 |
| 登录认证 | openid-client（OIDC，默认关闭） | 5 |
| 字体 | Geist 可变字体 | — |

前后端统一使用 TypeScript + ESM，后端由 Node 22 原生类型擦除直接运行 `.ts`。业务时间戳一律表示上海 wall-clock 的绝对毫秒，浏览器和服务器设成别的时区，「今天 / 逾期」也不漂。

## 快速开始

前置要求：Node.js 22.18+（原生运行 TypeScript，`.env` 自动加载依赖 `process.loadEnvFile`），MariaDB 10.4+（或 MySQL 8）。

```bash
# 1. 创建数据库与用户（示例）
# CREATE DATABASE `ai-schedule-butler`;
# CREATE USER 'todo'@'localhost' IDENTIFIED BY '你的密码';
# GRANT ALL PRIVILEGES ON `ai-schedule-butler`.* TO 'todo'@'localhost';

# 2. 安装依赖（根目录与 server 各一次）
npm install
cd server && npm install && cd ..

# 3. 按需配置环境变量（都有默认值，见 server/.env.example）
cp server/.env.example server/.env
# 启动时自动加载 server/.env，环境变量优先于文件里的同名项

# 4. 构建前端
npm run build

# 5. 启动（单进程同时托管页面与 API，建表自动完成）
npm run server
```

打开 `http://localhost:8787` 即可使用。

### 日常开发（热重载）

```bash
npm run dev         # 前端 Vite，监听 0.0.0.0:5173，/api 自动代理到 8787
npm run dev:server  # 后端 Fastify，node --watch 自动重启
npm run typecheck   # 前后端 + 脚本全量类型检查（tsc -b）
npm test            # 前端纯逻辑用例（src/lib/*.test.ts，node:test）
cd server && npm test  # 后端用例（node:test）
```

局域网其他设备经 `http://<本机IP>:5173` 直接访问。

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `SERVER_HOST` | `0.0.0.0` | 监听地址 |
| `SERVER_PORT` | `8787` | 服务端口 |
| `MYSQL_HOST` | `127.0.0.1` | 数据库地址 |
| `MYSQL_PORT` | `3306` | 数据库端口 |
| `MYSQL_USER` | `todo` | 应用账号 |
| `MYSQL_PASSWORD` | `todo_day` | 应用密码 |
| `MYSQL_DATABASE` | `ai-schedule-butler` | 库名 |
| `MYSQL_CONNECTION_LIMIT` | `5` | 连接池上限 |
| `AUTH_ENABLED` | `false` | 群晖 SSO 登录开关，详见下文 |
| `OIDC_ISSUER_URL` | — | 群晖 Well-known URL（或基础地址） |
| `OIDC_CLIENT_ID` | — | OIDC 应用 ID |
| `OIDC_CLIENT_SECRET` | — | OIDC 应用密钥 |
| `OIDC_REDIRECT_URI` | — | 回调地址，须与群晖填写一致 |
| `SESSION_TTL_HOURS` | `168` | 会话有效期（小时） |
| `AUTH_COOKIE_SECURE` | `false` | HTTPS 部署时打开 |
| `ATTACHMENT_DIR` | `server/data/attachment` | 任务附件存储目录 |
| `ATTACHMENT_MAX_SIZE` | `20971520` | 单个附件大小上限（字节，默认 20MB） |

### 群晖 SSO 登录

默认不开启，应用处于无鉴权状态。打开步骤：

1. 群晖安装 **SSO Server** 套件，启用其中的 **OIDC** 服务（Service 页面）。
2. SSO Server → 应用程序 → 添加：类型选 OpenID Connect，Redirect URI 填 `https://你的应用地址/api/auth/callback`。
3. 复制应用的 Client ID / Client Secret；Service 页面复制 Well-known URL。
4. 服务端配好上表五个 `AUTH_*` / `OIDC_*` 变量并重启。未登录访问会被重定向到群晖登录页，授权后回到应用。
5. 应用本身不存密码，只记群晖用户名与会话；登出访问 `/api/auth/logout`，删本地会话后落到「已退出」页。
   IdP 若支持 OIDC 登出端点（`end_session_endpoint`）会连带注销 SSO 会话；群晖 SSO 目前不支持该端点，退出后群晖 SSO 会话仍在，重新登录免密。

注意：

- 应用地址可以用 IP（如 `http://192.168.1.10:8787`）。此时 `AUTH_COOKIE_SECURE` 保持 `false`。HTTP 下会话 Cookie 明文传输，公网裸 IP 建议套反代上域名证书。
- 群晖地址用 IP 时 OIDC 仍走 HTTPS（5001 端口）。Node 默认拒绝自签证书，登录会报 `self-signed certificate`。解法：给 NAS 配域名并申请证书（推荐），或导出群晖证书后设 `NODE_EXTRA_CA_CERTS=/path/to/synology.pem`。
- 本功能只做登录门禁，所有登录用户共享同一份数据。
- 人员管理页可把群晖 SSO 用户名绑到员工：登录用户名与员工 `ssoUser` 字段一一对应，一个用户名只能绑一个员工。
- 登录后未绑定员工会自动弹出绑定面板，从「未绑定员工」中选一个确认即完成绑定（`POST /api/auth/bind`，普通用户也可自助，不受整包 PUT 的管理员限制）；人员页员工区的「添加绑定」按钮是同一入口。

### 辅助脚本

```bash
npm run holiday   # 更新放假数据（每年跑一次，需访问网络）
node scripts/import-super-productivity.ts <备份.json> [--dry]   # 导入 Super Productivity 收件箱任务；--dry 只打印统计；【关键字】自动转 #关键字
```

网站本身离线可用，只有更新放假数据和导入旧数据需要跑脚本。

## API 一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 数据库探活，返回上海时区本地时间 |
| GET | `/api/state` | 拉取全量状态；无数据返回 `{"state": null}` |
| PUT | `/api/state` | 整体保存状态；校验失败返回 400 与字段级错误；带 `X-Client-Id` 用于 SSE 回显抑制 |
| GET | `/api/state/event` | SSE 订阅状态变更（`?clientId=`），150ms 防抖推送，25s 心跳 |
| POST | `/api/state/notify` | MCP 写库后的本机回环通知，仅放行无 `X-Forwarded-For` 的回环直连 |
| GET | `/api/auth/login` | 重定向到群晖登录页（AUTH_ENABLED 时才注册） |
| GET | `/api/auth/callback` | 群晖登录回调，建立会话后跳回首页 |
| GET | `/api/auth/logout` | 销毁本地会话；IdP 支持登出端点则连带注销，否则落「已退出」页 |
| GET | `/api/auth/logged-out` | 退出后的落地页，含重新登录入口 |
| GET | `/api/auth/me` | 返回当前登录用户名与角色，未登录 401 |
| POST | `/api/auth/bind` | 自助绑定：登录人认领一位未绑定员工（认证开启时） |
| GET / PATCH | `/api/user` | 用户角色列表 / 任免角色，仅管理员（认证开启时） |
| POST | `/api/log` | 前端操作上报，只收白名单动作 |
| GET | `/api/log` | 读取操作日志，支持动作、条目过滤与分页 |
| POST | `/api/attachment?name=...` | 上传附件（原始二进制流），校验扩展名与大小后原子落盘，返回附件元数据 |
| GET | `/api/attachment/:id` | 读取附件：图片内联预览，文档或带 `?download=1` 时按原文件名下载 |

前端同步策略：启动先读 localStorage 立即渲染，再从服务端拉全量覆盖；此后每次变更先落本地缓存，再防抖 500ms 推送服务端（带 `X-Client-Id`）；推送失败 toast 提示并每 5 秒静默重试。其他标签页与设备经 SSE（`/api/state/event`）实时收到变更通知后拉取；SSE 不可用时由 20 秒轮询与切回前台兜底。MCP 写库后经 `/api/state/notify` 触发同一广播。

## MCP 服务

`server/src/mcp/server.ts` 是一个 stdio 传输的 MCP server，让 AI 助手直接管理待办，自然语言语义与网页录入一致。

```bash
cd server && npm run mcp
```

在 MCP 客户端注册 stdio server，命令：

```bash
node <项目路径>/server/src/mcp/server.ts
```

客户端配置示例（如 Kimi Code、Claude Desktop）：

```json
{
  "mcpServers": {
    "todo-day": {
      "command": "node",
      "args": ["/绝对路径/ai-schedule-butler/server/src/mcp/server.ts"]
    }
  }
}
```

补充说明：

- 服务名 `todo-day`，当前版本 `1.2.0`；依赖 Node 22.18+ 原生运行 TypeScript。
- 启动自动加载 `server/.env`，已存在的环境变量优先；未配 `MYSQL_*` 时用默认值。
- 工具入参用 zod 校验；写操作串行执行并记录 `mcp-*` 操作日志，随后回环通知网页广播 SSE。

工具一览（21 个）：

| 工具 | 说明 |
| --- | --- |
| `getListTodo` | 按状态、日期桶、关键字、象限、部门、员工过滤读取，支持排序与分页；结果含番茄数与留言数 |
| `getStatTodo` | 待办总览：状态 / 日期桶 / 关键字 / 象限分布，部门员工负载，今日与本周完成数，番茄数合计 |
| `getListReply` | 读取任务留言线程 |
| `getListOpLog` | 读取操作日志；`action` 传 `mcp` 匹配全部 MCP 操作 |
| `getListDept` / `getListEmp` | 读取部门 / 员工列表，员工含 SSO 绑定 |
| `getListUser` | 读取用户与角色 |
| `addItemTodo` | 自然语言新增，如「明天 交周报 重要」 |
| `addListTodo` | 批量新增：每行一条自然语言，解析规则同上 |
| `setStatusTodo` | 修改状态：待完成 / 进行中 / 已完成；传 idList 可批量 |
| `patchItemTodo` | 改标题、日期、象限、关键字、备注、番茄数 |
| `setAssignTodo` | 部门 / 员工 / 执行 / 提交四路指派：不传不变、0 清除、正数设置 |
| `addItemReply` | 追加留言 |
| `removeItemTodo` | 按 id 批量删除 |
| `addItemDept` / `renameItemDept` | 新增 / 重命名部门 |
| `removeItemDept` | 删除部门：级联删除其员工，并清除任务上的相关指派 |
| `addItemEmp` / `moveItemEmp` / `removeItemEmp` | 新增（可绑 SSO）/ 调部门 / 删除员工，删除时清除任务上的相关指派 |
| `setBindEmp` | 绑定 / 解绑员工 SSO 用户名 |

## 目录结构

```
index.html              入口
src/
  main.tsx              React 挂载
  App.tsx               壳：侧边栏、视图切换、同步逻辑、导出
  components/           Sidebar / Planner / Board / Kanban / List / ListSearch /
                        BigCalendar / Progress / Feed / FeedDoneAdd / Team / PomoDock / Log
  lib/
    api.ts              服务端状态同步与附件上传客户端
    attachment.ts       附件纯逻辑：类型/大小校验、体积格式化
    attachment-panel.ts 任务附件面板：多选上传、粘贴截图、大图预览与文档下载
    date-input.ts       日期录入框与日期+时刻组合录入
    use-state-sync.ts   状态同步 Hook：启动拉取、防抖推送、SSE 订阅、轮询兜底
    state-sync.ts       整包同步纯逻辑：拉取门禁、状态比对（忽略运行中番茄钟派生毫秒）
    route.ts            地址栏路由：/<id> 路径 ↔ 视图
    todo.ts             纯逻辑：上海时区日期换算、解析、分桶、种子数据
    pomo.ts             番茄钟纯逻辑：时长常量、番茄数、会话工厂
    holiday.ts          节假日查询：放假日与调休，Map 索引
    holiday-data.json   国务院放假安排数据
    bind.ts             自助绑定员工面板
    heat.ts             18 周热力格数据
    edit.ts             编辑抽屉
    kit.ts              主题、图表、toast、CSV
    tool.ts             海报、分享链接、屏幕栈、store
    types.ts            Item / Reply / PomoRun / State / Dept / Emp / Attachment 类型
    state-sync.test.ts  同步比对用例（node:test）
    todo.test.ts        解析与分桶用例（node:test）
    attachment.test.ts  附件纯逻辑用例（node:test）
  styles/               kit.css（token）→ tool.css（壳）→ app.css（页面）→ nav.css（侧边栏宫格导航）
scripts/                辅助脚本（TypeScript + ESM）
  fetch-holiday.ts      更新放假数据
  import-super-productivity.ts  导入 Super Productivity 备份
server/                 Fastify 后端（TypeScript + ESM，Node 22 原生运行）
  tsconfig.json         后端类型检查配置（NodeNext + erasableSyntaxOnly）
  src/types.ts          Fastify 请求扩展、MySQL 行类型与日志/绑定类型
  src/config.ts         环境变量配置（带默认值）
  src/common.ts         toSafeInt、formatLocalDateTime（luxon，上海时区）
  src/db.ts             连接池 + 幂等建表
  src/repo/state.ts     loadState / upsertState、bindEmpSso 自助绑定
  src/repo/session.ts   登录会话（token 存 sha256 摘要）
  src/repo/user.ts      用户角色（app_user 表，首登兜底 admin）
  src/repo/op-log.ts    操作日志（op_log 表，动作白名单）
  src/route/state.ts    /api 路由 + 入参校验；部门员工字段仅管理员可整包改
  src/route/auth.ts     群晖 OIDC 登录 + 访问守卫
  src/route/user.ts     用户角色管理，仅管理员（认证开启时注册）
  src/route/op-log.ts   日志上报与读取
  src/route/attachment.ts  附件上传与预览/下载接口（流式收发，无新增依赖）
  src/service/attachment.ts  附件扩展名白名单、文件名清洗与下载头
  src/repo/attachment.ts  附件磁盘原子读写与元数据管理（server/data/attachment/）
  src/service/state-hub.ts  进程内 SSE 广播中心：150ms 防抖、回显抑制、25s 心跳
  src/route/state-event.ts  SSE 订阅（/api/state/event）与 MCP 回环通知（/api/state/notify）
  src/mcp/              MCP 服务（stdio）+ notify.ts 写库后回环通知
  src/server.ts         入口，托管 dist/
  test/                 后端用例（npm test）
public/fonts/           Geist 字体
```

## 截图

> 待补充：规划页、四象限看板、月历（含节假日标注）、完成动态、番茄钟。

## 已知限制

- **登录只是门禁**：未开 `AUTH_ENABLED` 时任何能访问服务的人可读写；开启后所有登录用户仍共享同一份数据，按用户隔离需要另做。
- **整体同步的并发覆盖**：两端同时编辑时，后保存者覆盖先保存者。数据量小可接受；冲突合并需引入版本号。
- MCP 工具调用串行执行；整状态替换模型下，MCP 写入与浏览器同时编辑存在覆盖风险。

## 路线图

- [x] 群晖 SSO 登录门禁
- [ ] 按用户隔离数据
- [ ] 数据版本号与冲突合并
- [ ] 真实截图与演示视频

## 开发约定

编码与提交约定见 [AGENTS.md](AGENTS.md)：中文常规提交格式、命名后缀（List / Map / Set）、时区锁死 Asia/Shanghai、全仓库 TypeScript + ESM 等。改动行为时同步更新 README 与 [project-analysis.md](project-analysis.md)。

## License

[MIT](LICENSE)
