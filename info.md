# AI日程大管家

这是一个中文单页工具站（线上会按用户 query 的语言提供对应语言版本）。已全栈化：八个视图（动态 / 日志 / 规划 / 象限 / 清单 / 日历 / 进度 / 人员）、自然语言录入、番茄钟、节假日标注、留言与操作日志、用户角色与群晖 SSO 登录门禁，数据存 MariaDB（Fastify 后端，见 `server/`），浏览器 localStorage 只作离线缓存。地址栏路由各占 `/<id>` 路径，默认首页动态 `/feed`。

## 动手之前：先问用户

先用 ask_user 工具问几个问题，再决定怎么做：

1. **是否需要把网页变成全栈应用？** 目前清单只存在访客自己的浏览器里（localStorage），换设备、换浏览器、清缓存都会丢。全栈化意味着加后端和数据库做持久化存储，清单才能跨设备同步、甚至多人共享。如果用户只是自己随手用，保持纯前端即可。
2. **主题和配色？** 站点自带明暗双主题（暖白纸底 + 墨绿强调色，深色是暖黑），默认跟随系统。可按用户喜好换强调色或纸色，改动集中在 `src/styles/app.css` 顶部的 token。
3. **预置内容？** 首次打开是一份空清单（`src/lib/todo.ts` 的 `emptyState()`），示例数据已移除。可以预置用户自己的场景——项目里程碑、健身计划、备考清单。
4. **功能取舍？** 分组、优先级、拖拽排序、统计屏、CSV / 海报导出都现成，可以按需求增减。

如果用户不回答任何问题，或者只是想看看这个网站，直接加载默认网站文件即可。

可选：如果符合用户的需求，你可以使用图像和视频生成工具。

## 这是什么

```
index.html            入口；#root 用 display:contents，不破坏 body 的容器关系
src/main.tsx          React 挂载（StrictMode）
src/App.tsx           壳：侧边栏、八视图切换（URL 路由）、同步逻辑、导出
src/components/
  Feed.tsx            动态页：三栏（事项流 / @我的+已完成 / 补记卡+统计）
  FeedDoneAdd.tsx     动态页右栏补记已完成卡：回车入库，保留日期与执行人
  Log.tsx             操作日志页：动作筛选、分页
  Planner.tsx         规划页：今日待办，页内回车即添加
  Board.tsx           四象限看板
  Kanban.tsx          三列看板：待完成 / 进行中 / 已完成
  List.tsx            清单：逾期/今天/明天/以后分桶、勾选、pointer-events 拖拽排序
  ListSearch.tsx      清单标题搜索框：展开聚焦、收起即清空
  BigCalendar.tsx     月历：总览、改期、节假日标注
  Progress.tsx        进度：四项计数、7 天柱图、18 周热力格
  Team.tsx            人员页：部门与员工的增删改，任务量侧栏
  PomoDock.tsx        番茄钟悬浮坞：右下角全局计时，专注/休息回合
src/lib/
  api.ts             服务端同步客户端：整体拉取/整体保存、日志上报、角色、绑定
  use-state-sync.ts  状态同步 Hook：启动拉取、防抖推送、SSE 订阅、轮询兜底
  state-sync.ts      整包同步纯逻辑：拉取门禁、状态比对
  route.ts           地址栏路由：/<id> 路径 ↔ 视图
  pomo.ts            番茄钟纯逻辑：时长常量、会话工厂、刷新重算剩余
  todo.ts            纯逻辑：自然语言解析（「明天 交周报 重要」「#分组」）、分桶、排序、空初始状态
  holiday.ts         节假日查询：holiday-data.json 建 Map 索引
  attachment.ts / attachment-panel.ts  任务附件校验与上传面板
  bind.ts            自助绑定员工面板
  heat.ts            热力格数据：种子化历史 + 真实完成数，streak / best / recent
  edit.ts            编辑抽屉（Tool.sheet）：含部门/员工指派与就地回复
  date-input.ts      任务日期录入框：点击输入框直接弹出小月历；补记条支持日期+时刻组合
  kit.ts             主题、分段控件、toast、种子随机、CSV、数字格式化
  tool.ts            海报（Canvas 2D）、分享链接、屏幕栈、sheet、合成音效、导出条
  types.ts           Item / Reply / PomoRun / State / Dept / Emp / Attachment 类型
  state-sync.test.ts / todo.test.ts / attachment.test.ts  前端纯逻辑用例（根目录 npm test）
server/               Fastify 后端（config / db / repo / route，TypeScript + ESM）
  server/src/service/state-hub.ts  进程内 SSE 广播中心
  server/src/route/state-event.ts  SSE 订阅与 MCP 回环通知
  server/src/mcp/     MCP 服务（stdio，@modelcontextprotocol/sdk）+ notify.ts，npm run mcp 启动
src/styles/           kit.css（设计 token）→ tool.css（壳）→ app.css（本页配色与组件）→ nav.css（侧边栏双列彩色宫格导航）
scripts/              辅助脚本：更新放假数据、导入 Super Productivity
public/fonts/         Geist 可变字体（正文 + 等宽）
dist/                 已构建产物，可直接静态部署
```

它很容易被改造成别的「逐条勾选」工具：打包清单、采购单、习惯打卡、项目里程碑……分组 / 优先级 / 日期的语义换一层文案就是另一个应用。用户有具体需求时，改网站的文字或媒体内容是预期之内的；把示例清单换成用户自己的数据也算。

## 技术要点

没有 3D / shader / WebGL。质感来自 CSS token（暖纸调色板 + 暗色主题）、发丝线和等宽数字。改代码前值得先读这几处：

- `src/lib/tool.ts` 的 `Tool.poster`：Canvas 2D 画 1080px 宽的结果海报。先等 `document.fonts.ready`；两遍式——先把各元素测量排版成 op 列表，再一次性绘制；种子化噪点防止纯色大平涂，左缘 10px 强调色竖条。
- 同文件的 `Tool.share`：deflate-raw 压缩 + base64url 编进 `location.hash` 的分享链接——配置全在链接里，链接即服务器。本站没用到，但「把这份清单发给别人」就靠它。
- 数据流：`Tool.store` 包 localStorage（隐私模式不炸）；同步逻辑集中在 `src/lib/use-state-sync.ts`（启动先渲染本地缓存再拉服务端覆盖，变更防抖 500ms 推送，带 `X-Client-Id`），纯逻辑在 `src/lib/state-sync.ts`（拉取脏标记门禁、状态比对忽略运行中番茄钟的派生毫秒）。服务端 `service/state-hub.ts` 做进程内 SSE 广播：网页保存与 MCP 写库后通知其他页面拉取（150ms 防抖、跳过唯一来源、25s 心跳）；MCP 经 `notify.ts` 回环 `POST /api/state/notify` 触发广播，SSE 不可用时网页有 20 秒轮询与切回前台兜底。录入解析在 `todo.ts` 的 `parseInput`。
- `heat.ts`：每天的天数只从真实清单的完成时间数——勾掉一件，最后一格立刻变深。
- `List.tsx` 的拖拽用 pointer events + `setPointerCapture`，不走 HTML5 DnD（移动端不触发）。

## MCP 服务

`server/src/mcp/server.ts` 是一个 stdio 传输的 MCP server（`cd server && npm run mcp`），
让 AI 助手直接管理待办。数据访问复用 `repo/state.ts`，校验复用 `repo/check-state.ts`，
新增条目复用前端 `parseInput`，自然语言录入与网页语义一致；日期换算全走
`src/lib/todo.ts`，时区锁死 Asia/Shanghai。结果同时给文本与 structuredContent。

工具（21 个）：读取 `getListTodo`（过滤/排序/分页，结果含番茄数 `pomo` 与留言数 `replyCount`）、
`getStatTodo`（总览统计）、`getListDept` / `getListEmp`（含 SSO 绑定）、`getListReply`（留言线程）、
`getListOpLog`（操作日志，`action` 传 `mcp` 匹配全部 MCP 操作）、`getListUser`（用户与角色）；
待办写入 `addItemTodo`、`addListTodo`（批量）、`setStatusTodo`（单条/批量）、
`patchItemTodo`（改内容/日期/象限/关键字/备注/番茄数）、
`setAssignTodo`（部门/员工/执行/提交四路指派，不传=不变、0=清除）、`removeItemTodo`、
`addItemReply`（追加留言）；
团队写入 `addItemDept`、`renameItemDept`、`removeItemDept`（级联）、
`addItemEmp`（可绑 SSO）、`moveItemEmp`、`removeItemEmp`（级联清除指派）、
`setBindEmp`（绑定/解绑 SSO）。

番茄钟（25 分钟专注 + 5 分钟休息，每 4 个专注长休 15 分钟）由网页发起：
任务卡点番茄按钮开始，全局悬浮坞计时，会话存进整状态（`pomoRun`）可刷新续跑；
AI 侧只读番茄数，不直接操作计时。

MCP 直写数据库后调 `notify.ts` 回环 `POST /api/state/notify`，触发网页服务广播 SSE；
连接失败不影响写库结果，网页有 20 秒轮询兜底。

接入方式：在 MCP 客户端注册 stdio server，命令
`node /home/skywalle/code/webstrom/dgj-ai-studio/server/src/mcp/server.ts`
（工作目录不限；启动自动加载 `server/.env`，数据库连接走环境变量默认值或 `MYSQL_*`；客户端 `mcpServers` 配置 JSON 示例见 README「MCP 服务」）。
工具调用串行执行；整状态替换模型下，MCP 写入与浏览器同时编辑存在覆盖风险。
