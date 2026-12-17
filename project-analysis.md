# AI日程大管家 项目分析

## 1. 项目概述

AI日程大管家是一个中文单页待办事项应用。它把任务管理拆成八个视图：动态、操作日志、规划页、四象限看板、双模式清单、月历、进度统计、人员管理；并内置番茄钟与节假日标注。录入走自然语言，数据落在服务端 MariaDB，localStorage 只当离线缓存。

应用已完成全栈化改造：任何设备打开同一地址，看到的是同一份清单。

## 2. 技术栈

| 层 | 选型 | 版本 |
| --- | --- | --- |
| 前端框架 | React | 19.2 |
| 构建工具 | Vite | 7.1 |
| 前端语言 | TypeScript | 5.9 |
| 后端框架 | Fastify | 5.x |
| 数据库驱动 | mysql2/promise | 3.x |
| 数据库 | MariaDB（MySQL 协议） | 11.8 |
| 时区处理 | luxon（锁死 Asia/Shanghai） | 3.x |
| 登录认证 | openid-client（OIDC，默认关闭） | 5.x |
| 字体 | Geist 可变字体（正文 + 等宽） | — |

前后端统一使用 TypeScript + ESM（Node >= 22.18 原生类型擦除直接运行后端 `.ts`）。业务时间戳一律表示上海 wall-clock 的绝对毫秒，换算工具集中在 `src/lib/todo.ts`（`dayTs` / `shYmd` / `wdOf` / `fmtDate`）。

## 3. 目录结构

```
index.html              入口；#root 用 display:contents 保持 body 容器链
src/
  main.tsx              React 挂载（StrictMode）
  App.tsx               壳：侧边栏、八视图切换（URL 路由）、导出
  components/           Sidebar / Planner / Board / Kanban / List / ListSearch /
                        BigCalendar / Progress / Feed / FeedDoneAdd / Team / PomoDock / Log
  lib/
    api.ts              服务端状态同步与附件上传客户端（含日志上报、角色、绑定）
    attachment.ts       附件纯逻辑：类型/大小校验、体积格式化
    attachment-panel.ts 任务附件面板：多选上传、粘贴截图、大图预览与文档下载
    date-input.ts       日期输入解析与格式化
    state-sync.ts       整包同步纯逻辑：拉取门禁、状态比对（忽略运行中番茄钟派生毫秒）
    state-sync.test.ts  同步与新指派判断用例（node:test，npm test）
    todo.test.ts        解析与分桶用例（node:test）
    attachment.test.ts  附件纯逻辑用例（node:test）
    use-state-sync.ts   状态同步 Hook：启动拉取、防抖推送、20 秒轮询、回到前台拉取
    route.ts            地址栏路由：/<id> 路径 ↔ 视图，默认首页动态 /feed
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
  styles/               kit.css（token）→ tool.css（壳）→ app.css（页面）→ nav.css（侧边栏宫格导航）
scripts/                辅助脚本（TypeScript + ESM，不属于运行时）
  fetch-holiday.ts      从 jsdelivr 拉 holiday-cn 最新放假安排合并进 holiday-data.json
  import-super-productivity.ts  把 Super Productivity JSON 备份的收件箱任务导入站内
server/                 Fastify 后端（TypeScript + ESM，Node 22 原生运行）
  tsconfig.json         后端类型检查配置（NodeNext + erasableSyntaxOnly）
  src/types.ts          Fastify 请求扩展、MySQL 行类型与日志/绑定类型
  src/config.ts         环境变量配置（带默认值）
  src/common.ts         toSafeInt、formatLocalDateTime（luxon，上海时区）
  src/db.ts             连接池 + 幂等建表
  src/repo/state.ts     loadState / upsertState、bindEmpSso 自助绑定、老库部门员工迁移
  src/repo/check-state.ts  State 入参校验
  src/repo/session.ts   登录会话（token 存 sha256 摘要）
  src/repo/user.ts      用户角色（app_user 表，首登兜底 admin）
  src/repo/op-log.ts    操作日志（op_log 表，动作白名单，MCP 直写）
  src/repo/attachment.ts  附件磁盘原子读写与元数据管理（server/data/attachment/）
  src/service/attachment.ts  附件扩展名白名单、文件名清洗与下载头
  src/route/attachment.ts  附件上传与预览/下载接口（流式收发，无新增依赖）
  src/service/state-hub.ts  进程内 SSE 广播中心：150ms 防抖、跳过唯一来源、25s 心跳
  src/route/state.ts    /api 路由 + 入参校验；部门员工字段仅管理员可整包改
  src/route/state-event.ts  SSE 订阅（/api/state/event）与 MCP 本机通知（/api/state/notify）
  src/route/auth.ts     群晖 OIDC 登录 + 访问守卫 + 自助绑定
  src/route/user.ts     用户角色管理，仅管理员（认证开启时注册）
  src/route/op-log.ts   日志上报（白名单校验）与读取（过滤 + 分页）
  src/mcp/              MCP 服务（stdio）+ notify.ts 写库后回环通知网页服务
  src/server.ts         入口，托管 dist/
  test/                 node:test 用例（npm test）
public/fonts/           Geist 字体
```

## 4. 数据模型

`src/lib/types.ts` 定义核心类型。

Item（单条任务）：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| id | number | 前端 nid 派发 |
| t | string | 任务内容 |
| due | number | 到期日零点时间戳（上海），0 表示没排期 |
| tagList | string[] | 关键字列表；旧数据单值 g 读取时迁移成数组 |
| deptId | number? | 指派部门 |
| empId | number? | 旧版归属员工：任务面板已移除入口，仅兼容旧数据与 MCP |
| execEmpId / subEmpId | number? | 执行员工 / 提交员工（任务面板的两个员工字段）；卡片与统计经 `assigneeIdOf` 优先取执行员工、回退 `empId` |
| quad | 1-4 | 四象限（重要 × 紧急） |
| status | 0-2 | 待完成 / 进行中 / 已完成 |
| done | boolean | 冗余标记，兼容旧数据 |
| at | number | 完成时间戳 |
| createdAt / assignAt | number? | 创建 / 最近改派执行人的时间戳，用于动态页「新指派」提醒；旧数据可缺省 |
| note | string | 备注（富文本 HTML；旧任务可能内嵌 base64 图片，点击可放大） |
| attachmentList | Attachment[]? | 附件元数据列表（id / name / mime / size / url），二进制存服务端磁盘 |
| pomo | number? | 已完成番茄数 |
| replyList | Reply[]? | 留言列表：动态页快速回复产生，随任务整包同步 |

Reply（一条任务留言）：id、empId（留言员工；0 表示入口未绑定身份）、text、at。

PomoRun（全局唯一番茄钟会话）：itemId、kind（focus / break）、endAt（未暂停时的截止时刻）、leftMs（暂停时的剩余）、cycle（本链条已完成的专注数，每 4 个一次长休）、paused。

Dept / Emp（团队）：`deptList` 部门、`empList` 员工；员工可带 `ssoUser` 绑定群晖 SSO 用户名（一个用户名只绑一个员工）。

State（全站状态）：`items` 数组 + `sort` 排序方式 + `nid` 下一个 id + `deptList` / `empList` + `pomoRun` + `titles` 自定义象限与列名。

业务表除单行存全量 State 的 `todo_state` 外，还有三张：`session`（登录会话，token 存 sha256 摘要）、`app_user`（username + role）、`op_log`（at / actor / action / item_id / item_title / detail，部门员工也落 `dept` / `emp` 两张表，`sso_user` 列在 `emp` 上）。

## 5. 后端设计

后端按 AGENTS.md 的 Node.js 约定编写：TypeScript + ESM、NodeNext 显式 `.ts` 导入、单引号、分号、方法名「动词 + 单名 + 后缀」。

- **config.ts**：`getServerConfig()` / `getDbConfig()` 读环境变量。数值先过 `toSafeInt` 校验，脏值在启动前抛错。
- **common.ts**：`formatLocalDateTime` 用 luxon 锁死上海时区输出 `yyyy-LL-dd HH:mm:ss`。
- **db.ts**：mysql2 连接池是模块级单例。`initSchema()` 幂等建表，库被清空也能自愈。
- **repo/state.ts**：单行 JSON 存全量 State（id 固定 1）。`INSERT ... ON DUPLICATE KEY UPDATE` 单语句原子完成，并发保存不会互相覆盖出脏行。
- **repo/check-state.ts**：State 入参校验，错误文案带字段下标（如 `state.items[0].t 为空`），前端与 MCP 共用。
- **repo/session.ts**：登录会话。浏览器持原始 token，库里只存 sha256 摘要，泄库不泄会话；默认有效期 168 小时。
- **repo/user.ts**：用户角色（app_user 表）：admin 管部门员工与用户角色，user 只管待办。角色每次请求从库里读，改角色立即生效。首个登录者兜底成 admin，避免系统里没人能管角色。
- **repo/op-log.ts**：操作日志（op_log 表）。动作走白名单（add/quick-add/edit/delete/status/due/quad/assign/pomo/reply/bind + 8 个 mcp-*），路由层与 MCP 共用；时间锁死上海 wall-clock。
- **repo/state.ts 的 bindEmpSso**：自助绑定不走整包 PUT（普通用户无权整包改 empList），直接条件更新 emp 表 sso_user 列；两人同时认领同一员工只有一个 affectedRows = 1；老库未迁移时整包写回顺带迁移。
- **route/auth.ts**：群晖 OIDC 登录。`/api/auth/login` 重定向到 SSO 登录页，`callback` 建会话种 Cookie，`logout` 销毁本地会话并跳群晖登出端点杀 SSO 会话（端点不可用时仅退本地并落「已退出」页），`me` 返回用户名与角色，`bind` 自助绑定员工。登录事务的临时态（state → nonce/PKCE）只放内存，进程重启只让登录到一半的人重试一次。`AUTH_ENABLED=true` 时挂 onRequest 守卫：未登录访问 `/api/*` 一律拦到登录页，守卫把 username 与角色挂到 `req.authUser` / `req.authRole`。OIDC client 进程内缓存，discover 每进程只做一次。
- **route/state.ts**：`/api` 路由；`checkPermDeptEmp` 把整包里的部门员工字段收紧为仅管理员可改（普通用户提交时剔除该字段，服务端比对拒绝越权）。校验失败返回 400 与字段级错误；错误一律带上下文抛出，不静默吞错。保存成功后调用 `stateHub.notifyChange(x-client-id)` 广播。
- **service/state-hub.ts + route/state-event.ts**：原生 SSE 单向推送变更通知，不引入 WebSocket 依赖。`reply.hijack()` + `setTimeout(0)` 保持长连接，`X-Accel-Buffering: no` 关闭反代缓冲；150ms 防抖合并连续保存，窗口内唯一来源的客户端不收自己的回显；25 秒心跳防代理空闲断连。`POST /api/state/notify` 只放行无 `X-Forwarded-For` 的回环直连，供 MCP 进程写库后触发广播。
- **route/user.ts**：用户角色管理，路由入口统一查 admin 角色，非管理员 403；只在认证开启时注册。
- **route/op-log.ts**：`POST /api/log` 上报只收白名单动作，校验失败返回文案不抛异常；`GET /api/log` 按动作（mcp 前缀匹配）/ itemId 过滤，limit 上限 500。
- **附件链路（route/service/repo/attachment.ts）**：`POST /api/attachment?name=...` 在独立封装作用域接管原始请求流，按扩展名白名单（安全位图 + PDF/Office/文本/ZIP）校验后流式写 `.tmp` 并原子 rename，超限即中断清理；默认目录 `server/data/attachment/`，单文件上限 `ATTACHMENT_MAX_SIZE`（默认 20MB）。`GET /api/attachment/:id` 对安全位图内联返回，文档或 `?download=1` 按 RFC 5987 原文件名下载，统一加 `nosniff`；开启登录时受全局 `guard` 保护。任务只存 `attachmentList` 元数据，移除/取消不立即物理删除磁盘文件，避免整包并发覆盖产生死链。
- **server.ts**：数据库不可用就拒绝启动——持久化是核心能力，静默降级等于丢数据。检测到 `dist/` 存在时用 @fastify/static 托管，单进程同时供页面与 API。

## 6. API 一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | /api/health | 数据库探活，返回上海时区本地时间 |
| GET | /api/state | 拉取全量状态；无数据返回 `{"state": null}` |
| PUT | /api/state | 整体保存状态；校验失败返回 400 与字段级错误；带 `X-Client-Id` 用于 SSE 回显抑制 |
| GET | /api/state/event | SSE 订阅状态变更（`?clientId=`），服务端 150ms 防抖推送 `state-changed` |
| POST | /api/state/notify | MCP 写库后的本机回环通知，带 `X-Forwarded-For` 或非回环地址返回 403 |
| GET | /api/auth/login | 重定向到群晖登录页（AUTH_ENABLED 时才注册） |
| GET | /api/auth/callback | 群晖登录回调，建立会话后跳回首页 |
| GET | /api/auth/logout | 销毁本地会话；IdP 支持登出端点则连带注销群晖会话，否则落「已退出」页 |
| GET | /api/auth/logged-out | 退出后的落地页，含重新登录入口 |
| GET | /api/auth/me | 返回当前登录用户名与角色，未登录 401 |
| POST | /api/auth/bind | 自助绑定：登录人认领一位未绑定员工，冲突返回 409/400 |
| GET / PATCH | /api/user | 用户角色列表 / 任免角色，仅管理员（认证开启时注册） |
| POST | /api/log | 前端操作上报，只收白名单动作；MCP 动作由 MCP 进程直写 repo，不走此接口 |
| GET | /api/log | 读取操作日志，支持动作（mcp 为前缀匹配）、itemId 过滤与 limit/offset 分页 |
| POST | /api/attachment?name=... | 上传附件（原始二进制流），校验扩展名与大小后原子落盘，返回附件元数据 |
| GET | /api/attachment/:id | 读取附件：图片内联预览，文档或带 `?download=1` 时按原文件名下载 |

前端同步策略（`use-state-sync.ts`）：启动先读 localStorage 立即渲染，再从服务端拉全量覆盖；此后每次变更先落本地缓存，再防抖 500ms 推送服务端（带 `X-Client-Id`）；推送失败 toast 提示并每 5 秒静默重试。每个标签页生成 `clientId`（非安全上下文退回随机串），通过 `EventSource('/api/state/event')` 实时接收别人的变更通知并拉取；浏览器自动重连，`onopen` 时补拉一次防漏事件。SSE 不可用时由 20 秒轮询与切回前台（`visibilitychange` / `focus`）兜底。本地有未推送改动或推送在途时推迟拉取（记 `pendingPull`，保存完成后立即补拉），应用远端状态时不触发多余回写。接口返回 401 时前端自动跳 `/api/auth/login` 重新登录；侧边栏底部显示登录用户名与退出入口。番茄钟会话按 endAt 重算剩余：整状态可能是几分钟前同步过来的。

## 7. 前端架构

**数据流**：`useStateSync()` 持有单一 `st` state 并负责服务端同步，`App.tsx` 所有修改经 `patch` 做不可变更新（浅拷贝 items 数组）。`live` ref 保证防抖推送读到最新值。`norm()` 负责旧数据迁移：补齐部门员工字段、单值 g 迁成 tagList、pomoRun 按 endAt 复活。写操作经 `logOp()` 顺手上报操作日志（`POST /api/log`，白名单动作），失败不阻断主流程。

**自然语言录入**（`todo.ts` 的 `parseInput`）：一行字同时解析象限（「重要」「紧急」自由组合）、状态（「进行中」）、日期（今天/明天/后天/下周/月日）、所有 `#` 关键字；英文关键字统一转大写（`neo` → `NEO`），速加、编辑面板与规划页同一口径。手机打字是唯一高频录入方式，所以解析器优先于表单。

**地址栏路由**（`route.ts`）：八个视图各占一条 `/<id>` 路径，默认首页为动态 `/feed`；用 History 不用 hash——`Tool.share` 的分享链接占用 `location.hash`。初始值从 URL 解析，刷新与直达链接落在原页面；切视图压历史记录，前进后退经 popstate 同步；未知路径 replace 成规范地址；标签页标题随视图切换。服务端 `setNotFoundHandler` 把未知路径兜底成 `index.html`。

**视图层**（侧边栏八项）：

- `Planner`：规划页，左侧逾期列（定宽 266px，仅未完成）保持不变；右侧 `.pweek` 把今天起 7 天纵向堆叠为 7 条横向行，每行用网格将日期表头与「添加」按钮放在左栏，任务卡片在右栏横向排列（超出时行内横向滚动），7 行平分可视高度。手机端逾期列置顶通栏、7 天依次排在下方。支持跨天拖拽改期与行内拖拽排序（按横向中点判断落点），任务卡片带番茄钟面板。
- `Board`：艾森豪威尔四象限，象限与列名可重命名。
- `Kanban`：待完成/进行中/已完成三列，pointer events + setPointerCapture 拖拽（HTML5 DnD 移动端不触发）。
- `List`：按逾期/今天/明天/以后/没排期/已完成分桶，全部清单模式支持筛选与四种排序。
- `BigCalendar`：月历总览，可改期；经 `holiday.ts` 标注放假日与调休日（Map 索引，每格一次查找）。
- `Progress`：四项计数、7 天柱图、18 周热力格，清理已完成、导出 CSV 与海报。
- `Feed`：动态页三栏。桌面/平板端右栏顶部放快速添加框，其下、「这一周」上方常驻「补记已完成」卡片（`FeedDoneAdd.tsx`，手机端快速添加框仍在动态流上方）：打开页面即可直接竖排填写任务名（支持 `#关键字` 与「重要/紧急」）、完成日期时刻（默认现在，可改过去时间）与执行人，回车直接以「已完成」入库并保留日期便于连续补记。左栏信息流（全部 / 我提交的）列未完成事项，按到期日升序、逾期自然靠前，没排期的在最后；「全部动态」卡片在执行人旁标注提交人（如「宋健 提交」）。中栏常驻「@我的」（只列与我相关的未完成事项，按到期日升序）与已完成清单（勾选框可取消完成）；右栏放补记卡与统计。完成人行只显示人名：执行员工优先，归属员工兜底，不回退部门名。备注纯文本预览与留言线程，留言随任务整包同步；本地存「已读水位」（`feed-read-at`），晚于水位的完成、新指派（`createdAt` / `assignAt`）与新留言计入角标，新指派卡片带「新指派」徽标高亮。任务面板（`edit.ts`）同样能就地回复；保存时 replyList 以库中最新为准，面板打开期间的回复不会被表单旧快照盖掉。
- `Log`：操作日志页。动作筛选 chip（MCP 是伪动作，按 `mcp-` 前缀匹配）、每页 100 条。
- `Team`：部门员工增删改与任务量侧栏（按执行员工优先统计待办）；角色管理（仅 admin）。任务面板（`edit.ts`）只保留部门、执行员工、提交员工，不再提供旧版「员工」入口。
- `PomoDock`：番茄钟控制柄 + 悬浮坞。倒计时只驱动重渲染，归零结算在 interval 回调里做，每会话一份 ended 标志防止重复计番茄。

**样式体系**：四层 CSS。`kit.css` 定义设计 token（暖纸调色板 + 暗色主题、发丝线、等宽数字）；`tool.css` 画应用壳；`app.css` 写本页组件；`nav.css` 写侧边栏主导航的双列彩色宫格卡片（按 `data-c` 取色，关键字列表保持单列）。主题切换改 `data-theme`，图表通过 `kit.ts` 注册的 builder 原地重建，不重载页面。

**基础设施亮点**：

- `tool.ts` 的 `poster`：Canvas 2D 两遍式绘制 1080px 宽海报（先测量排版成 op 列表再一次绘制），等 `document.fonts.ready`，种子噪点防大平涂。
- `tool.ts` 的 `share`：deflate-raw 压缩 + base64url 编进 hash 的纯前端分享链接。
- `store`：包一层 try/catch，隐私模式下 localStorage 抛错也不炸。

## 8. 部署与运维

环境变量（均有默认值，见 `server/src/config.ts`）：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| SERVER_HOST | 0.0.0.0 | 监听地址 |
| SERVER_PORT | 8787 | 服务端口 |
| MYSQL_HOST | 127.0.0.1 | 数据库地址 |
| MYSQL_PORT | 3306 | 数据库端口 |
| MYSQL_USER | todo | 应用账号 |
| MYSQL_PASSWORD | todo_day | 应用密码 |
| MYSQL_DATABASE | ai-schedule-butler | 库名 |
| MYSQL_CONNECTION_LIMIT | 5 | 连接池上限 |
| AUTH_ENABLED | false | 群晖 SSO 登录开关；打开后 OIDC 四项必填，缺了启动即抛错 |
| OIDC_ISSUER_URL | — | 群晖 Well-known URL（或基础地址） |
| OIDC_CLIENT_ID | — | OIDC 应用 ID |
| OIDC_CLIENT_SECRET | — | OIDC 应用密钥 |
| OIDC_REDIRECT_URI | — | 回调地址，须与群晖填写一致 |
| SESSION_TTL_HOURS | 168 | 会话有效期（小时） |
| AUTH_COOKIE_SECURE | false | HTTPS 部署时打开（Secure Cookie 只在 HTTPS 下能写入） |
| ATTACHMENT_DIR | server/data/attachment | 任务附件存储目录 |
| ATTACHMENT_MAX_SIZE | 20971520 | 单个附件大小上限（字节，默认 20MB） |

首次部署：

1. 安装 MariaDB，创建库 `ai-schedule-butler` 与用户 `todo`（仅授权本库）。
2. `npm install`（根目录与 `server/` 各一次）。
3. `npm run build` 构建前端。
4. `npm run server` 启动；建表由服务自动完成。

日常开发（热重载）：

- `npm run dev`：前端 Vite，监听 0.0.0.0:5173，改代码即时热更新；`/api` 自动代理到 8787
- `npm run dev:server`：后端 Fastify，`node --watch` 改代码自动重启
- `npm run typecheck`：前后端 + 脚本全量类型检查（`tsc -b`）
- `npm test`：前端纯逻辑用例（`src/lib/*.test.ts`，node:test）
- `cd server && npm test`：后端用例（node:test）
- 局域网其他设备经 `http://<本机IP>:5173` 直接访问

辅助脚本：`npm run holiday` 每年跑一次更新放假数据；`import-super-productivity.ts` 一次性导入 Super Productivity 备份的收件箱任务，标题里的`【关键字】`自动转成 `#关键字` 开头（避免正文被 `#\S+` 吞掉），英文统一大写。

## 9. 已知限制与遗留问题

- **登录只是门禁**：未开 `AUTH_ENABLED` 时任何能访问服务的人可读写；开启后所有登录用户仍共享同一份数据，按用户隔离需要另做。
- **整体同步的并发覆盖**：两端同时编辑时，后保存者覆盖先保存者。数据量小可接受；冲突合并需引入版本号。
- **首屏拉取竞态**：已处理。拉取发出时与响应到达时各检查一次脏标记，本地一旦有未推送改动即放弃本次远端覆盖。
- **遗留组件**：`Calendar.tsx`、`Recap.tsx`、`Stats.tsx`、`Today.tsx` 未被 `App.tsx` 引用，是旧版残留，可清理。
- **info.md 描述滞后**：其中「数据存在 localStorage」等表述属于纯前端时代，以本文档为准。
