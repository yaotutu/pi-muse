# Pi Muse 服务端接入须知与变更记录（Client Notes）

> **本文用途**：服务端在持续演进过程中，每当产生**需要外部接入端注意的事项**（如新增可接入能力、行为/状态码调整、破坏性变更、易踩坑边界或对受限/无屏端的影响），由服务端 Agent 顺手记在此处。**无外部影响的重构或内部修复不记入**，避免流水账。

## 给接入端 Agent（怎么读）

1. **先明确自身形态**：先阅读 [客户端接入与协作指南](client-integration-guide.md)，判断当前接入端属于 `webhook`（无头/投喂）、`embedded-voice`（ESP32/智能音箱/CLI 等轻量对话端）还是 `rich-ui`（手机/Web/桌面富交互端），只接入自身需要的能力集。
2. **按标签筛选下方条目**：结合条目的**影响端形态**（`all` / `rich-ui` / `embedded-voice` / `webhook`）与**类型**（`breaking` / `feature` / `behavior` / `caveat`）核对是否影响自己的接入逻辑。
3. **以运行时契约为准**：精确路径、请求/响应字段、校验边界与错误码一律以目标实例免鉴权的 `GET /docs`、`GET /openapi.json` 及 `GET /api/health`（特别是 `serviceVersion.sourceHash`）为唯一事实源。
4. **反向提需求 / 查看留言**：需要服务端新增接口、调整字段或上报协议问题时，统一向工作区根目录中立收件箱 `client-requests.md` 按 `REQ-YYYYMMDD-NN` 模板追加诉求（不直接修改 `pi-muse-server/` 文件；独立环境可输出同格式文本交由用户转贴）；同时可顺便查看该收件箱中服务端留给对应项目的 `NOTE-*` 留言并自主决定处理或忽略。

## 给服务端 Agent（怎么记）

- **何时记录**：仅当本次服务端改动涉及以下情况时追加记录——
  - `breaking`：端点下线、字段/事件名/状态码/语义变化或破坏性校验收紧；
  - `feature`：新增可供外部接入端调用的能力或新端形态入口；
  - `behavior`：默认行为、分页/排序、超时/过期、时区或幂等条件调整；
  - `caveat`：多形态接入端（尤其嵌入式/语音/无头端）极易踩坑的协议细节或交互边界。
- **不要记录**：纯内部重构、未改变对外协议的 bug 修复、测试与文档排版调整，以及针对单个其他项目的建议或旧/无用文件提醒（这类非契约类跨项目留言请写入工作区根目录收件箱 `client-requests.md` 的 `NOTE-*` 区块，写完即止，其余不管）。
- **不要抄写 Schema**：写清楚“变了什么、哪类端受影响、接入端要注意什么、去 `/docs` 哪里查精确定义”，禁止手抄 JSON Schema 或字段清单。
- **倒序维护与定期清理**：新条目插在下方列表最顶部；已被后续变更覆盖，或已完全沉淀进 `/docs` 与 [client-integration-guide.md](client-integration-guide.md) 的长期稳定条目，必须立即清理或直接改写为最新事实，禁止保留失效旧表述再打括号补丁，保持文档精炼。

### 记录模板

```markdown
### YYYY-MM-DD — <简短主题>

- **影响端形态**：`all` / `rich-ui` / `embedded-voice` / `webhook`（可多选）
- **类型**：`breaking` / `feature` / `behavior` / `caveat`
- **契约入口**：`/docs` 对应分组或具体路径
- **要点与接入端注意**：
  - ...
```

---

## 变更与须知记录

### 2026-12-01 — 助手指令支持按版本保存

- **影响端形态**：`rich-ui`，其他端按需接入。
- **类型**：`feature`
- **契约入口**：`/docs` 的「助手设置」分组，`PATCH /api/assistant/instructions`。
- **接入端注意**：请求发送新 `instructions` 和上次读取的原文 `expectedInstructions`。收到 `409 INSTRUCTIONS_VERSION_CONFLICT` 时保留草稿，回读并展示当前原文，由用户核对后再提交。既有 `PUT` 继续无条件整份替换。

### 2026-12-01 — SOUL / USER 支持按版本单段保存

- **影响端形态**：`rich-ui`，其他端按需接入。
- **类型**：`feature`
- **契约入口**：`/docs` 的「人设」分组，`PATCH /api/profile`。
- **接入端注意**：从 `GET /api/profile` 获取原文并保留原始空白与换行。单段保存收到 `409 PROFILE_VERSION_CONFLICT` 时，保留草稿，重新读取并显示当前原文，由用户核对后再提交。既有 `PUT /api/profile` 继续按原有无条件保存语义运行。

### 2026-12-01 — Dream 修改或删除记忆需确认

- **影响端形态**：`rich-ui` / `webhook`
- **类型**：`behavior` / `feature`
- **契约入口**：`GET /api/dream`、`POST /api/dream/pending/:pendingId`
- **接入端注意**：带 `memoryChange` 的待决项展示整理时的原文及拟议结果，不提供目标选择。应用不传 `target`。`409 stale_memory` 表示原记忆已变更或删除，即使当前文本恰好是拟议结果。先回读待决列表和原记忆，不自动重试；建议仍可忽略。追加建议和自动新增记忆不变。

### 2026-12-01 — 长期记忆修改和删除需要原始版本

- **影响端形态** `all`
- **类型** `breaking`
- **契约入口** `/docs` 的「记忆」分组，`PATCH` 和 `DELETE /api/memories/{id}`。
- 修改和删除都需要 JSON 请求体，携带用户读到的版本。将该条目原始 `updatedAt` 与 `text` 原样放入 `expectedVersion`，包括原始空白和换行。
- 收到 `409 MEMORY_VERSION_CONFLICT` 时，保留修改草稿，通过详情接口读取并显示当前条目，待用户确认后再提交。条目已删除时返回 `404 MEMORY_NOT_FOUND`。

### 2026-11-30 — 主聊天 MCP 单服务选用开关

- `PATCH /api/assistant/mcp/:name` 接收 `{ "enabled": boolean }`，返回与 `GET /api/assistant/mcp` 相同的最新选用清单。
- 单独切换某个服务时使用 `PATCH`，仅修改该服务的主聊天选用状态，不影响其他服务、全局连接或子代理。未知服务返回 `404 NOT_FOUND`。
- `PUT /api/assistant/mcp` 保留整份替换语义，不要用旧清单拼接后提交单项修改。

### 浏览器操控页采用手机接管布局

- **影响端形态**：`rich-ui`
- **类型**：`behavior`
- **契约入口**：`GET /browser`、`/ws/browser`、`DELETE /api/browser/handoff`
- **要点与接入端注意**：接管请求会先激活目标标签再发送通知。内建操控页在顶部展示原因，底部提供「输入」和「我已完成」，导航和标签管理收到「更多」。入口、票据、HTTP/WS 消息格式和共享视口规则不变。以下旧版抽屉描述为历史记录。

### 2026-11-30 — 新增健康档案与记录

- **影响端形态**：`rich-ui`，其他形态可按需接入 REST。
- **契约入口**：`/docs`「健康记录」分组。业务路径为 `/api/health/profile` 与 `/api/health/records`。
- **接入端注意**：档案与记录由服务端持有。保存、修改或删除后按当前连接和筛选条件回读。记录 PATCH 必须携带读取时的 `version`（请求字段 `expectedVersion`）；`409 HEALTH_RECORD_CONFLICT` 表示记录已变化，请保留草稿，不自动重试。收到 `health_updated` 或重连 `ready` 后回读当前视图，事件仅携带实例标识。连接更换时清除旧请求结果，健康正文不写入接入端日志。

### 2026-11-30 — 用户通知基础契约

- **影响端形态**　`rich-ui` 及按需读取通知的客户端
- **类型**　`feature`
- **契约入口**　`/docs`「通知」分组及 `/api/events` 的 `notification_updated`。
- **要点与接入端注意**　通知使用 `GET /api/notifications` 按游标补读，并提供单条查询和幂等已读操作。SSE 只带通知 ID。日程到点已发布 `agenda_reminder`，并由通知服务投递主会话。定时执行主动请求时发布 `job_finished`，目标为可独立读取的执行记录。普通聊天和 Android 系统推送仍待接入。[用户通知接入](notification-development.md#客户端接入)

### 2026-11-29 — 下线目标和网页监控

- **影响端形态**　`all`
- **类型**　`breaking`
- **契约入口**　`/docs` 的「会话」「任务」分组与 `GET /api/events`。
- 目标和网页监控的 API 返回 `404`。会话计划清单与删除结果只返回定时任务信息。旧聊天保留目标名称正文，客户端可去掉目标链接和 `goals_updated` 订阅。
- 定时任务继续使用 `GET /api/jobs`。收到 `schedules_updated` 或重连后的 `ready` 时，已打开的任务列表重新读取，按会话查看时带当前 `sessionId`。依赖旧监控接口的客户端须先升级，以免任务列表加载失败。
- 服务端升级前，从实例配置移除 `runtime.monitorScanIntervalMs` 及 `tools.presentation.overrides` 中的 `goal` 和 `monitor`（如有）。已有目标表和监控文件留在原处。

### 2026-11-29 — 聊天可以引用日程事项

- **影响端形态**　`rich-ui`
- **类型**　`feature`
- **契约入口**　`/docs`「会话」分组，查看聊天 AG-UI 流与 `GET /api/conversation`。
- **要点与接入端注意**　聊天在终态前以 `CUSTOM business_references` 交付已校验的正文引用，同一引用随权威历史恢复。支持日程详情的接入端可按事项 ID 打开并回读 `GET /api/agenda/items/:id`。新版 `/openapi.json` 的 `x-business-references` 可按引用类型发现对应的同源读取路径和 ID 参数。语音端及无对应详情页的客户端可直接呈现消息正文。

### 2026-11-28 — 新增日程事项接口、提醒调度与事项回执（`/api/agenda/items*`）

- **影响端形态**：`rich-ui`（其余形态可按需接入 REST）
- **类型**：`feature`
- **契约入口**：`/docs`「日程」分组（`GET/POST /api/agenda/items`、`GET/PATCH /api/agenda/items/:id`、`POST /api/agenda/items/:id/reminders`、`PATCH/DELETE /api/agenda/items/:id/reminders/:reminderId`）、`/api/events` 的 `agenda_updated` 事件、聊天 SSE 的 `CUSTOM agenda_receipt` 事件
- **要点与接入端注意**：
  1. 事项是服务端持有的同一批记录，一条事项同时承载安排时间、截止时间和多条提醒，三者互相独立且都可为空。事项可完成、重新打开，也可经确认后通过 `DELETE /api/agenda/items/:id` 永久删除，关联提醒随事项移除。服务端不会自动置顶事项。
  2. 时间语义：`date` 是无时区含义的自然日，`time` 是 ISO 8601 时刻；没有偏移的时刻按服务端时区（`GET /api/health` 的 `timeZone`）解释，服务端统一返回 UTC ISO。绝对提醒只给自然日时缺省 09:00（服务端时区）；相对提醒 `before_start`/`before_due` 要求条目有对应锚点，缺失时返回 400。
  3. 生命周期：完成会取消尚未触发的提醒，重新打开不会复活；改期会重算仍在等待的相对提醒，锚点被清空的相对提醒被取消；替换提醒保留提醒 ID 但状态回到 `pending`；取消提醒只置为 `cancelled` 并保留在条目中。
  4. 提醒到点时，「已触发」状态与 `agenda_reminder` 通知一起提交。`agenda_updated` 提示重读事项，用户通知通过 `notification_updated` 提示补读。默认部署的系统渠道显示 `unavailable`。
  5. `agenda_updated` 只携带 `{ instanceId }`，不携带条目内容：接入端收到后必须重读 `GET /api/agenda/items`，`ready` 首帧后也应重读一次以补偿漏帧。
  6. 聊天流新增 `CUSTOM` 事件 `agenda_receipt`（`value` 为回执对象），同一份回执也写入 发起操作的会话历史助手消息的 `agendaReceipt` 字段。回执是保存当时的快照，接入端按 `id` 去重；查看或修改事项按回执里的 `itemId` 回读权威状态。
  7. 新增聊天路由型专职子代理 `agenda`（日程助手，默认启用），工具集固定为 `agenda_search`、`agenda_create`、`agenda_update`、`agenda_reminder` 与当前时间查询，不支持绑定 MCP；主助手通过 `subagent` 工具派发，自身不直接持有事项写入工具。

### 2026-11-27 — 新闻模块整体下线（全部 `/api/news/*` 端点、`news` Subagent 与 `news.sqlite` 移除）

- **影响端形态**：`all`（重点影响 `rich-ui`）
- **类型**：`breaking`
- **契约入口**：`/docs`「Subagents」「数据库」
- **破坏性变更**：
  1. 全部 13 个新闻端点（`/api/news/status`、`/api/news/sources*`、`/api/news/articles*`、`/api/news/refresh`、`/api/news/preferences` 的读取与保存）下线，调用返回 404；
  2. `GET /api/subagents` 与 `GET /api/subagents/:id` 只返回 4 个 Subagent（`sms`、`browser`、`habits`、`dream`），不再有 `news`；聊天路由型 Subagent 仅剩 `sms` 与 `browser`；
  3. `database` 工具与 `GET /api/database` 只支持逻辑库 `main`，不再有 `news` 库；
  4. `/api/events` 不再产生 `subagentId:"news"` 的更新事件；`GET /api/habits` 不再含 `news` 领域条目；
  5. 工作区不再托管 `subagents/news/AGENTS.md`。
- **接入端注意**：移除对上述端点与 `news` Subagent 的全部请求与 UI 逻辑；旧实例数据目录可能残留 `news.sqlite` 文件，服务端不再打开它，接入端也不应再引用。新闻能力后续将以独立服务形态重建，届时另行公告。

### 2026-11-27 — 新增标准 MCP 服务接入与热管理接口（`/api/mcp/servers*` 与 `/api/assistant/mcp`）

- **影响端形态**：`all`（重点影响 `rich-ui` 后续管理页）
- **类型**：`feature`
- **契约入口**：`/docs`「MCP」「助手设置」「Subagents」（`GET/PUT/PATCH/DELETE /api/mcp/servers*`、`GET/PUT /api/assistant/mcp`、`PATCH /api/subagents/:id`、`GET/PUT /api/subagents/:id/mcp`）
- **要点与接入端注意**：
  - 服务端只在全局唯一入口（`DATA_DIR/mcp.json`）声明和管理标准 MCP 服务（支持本地 `stdio` 子进程与远程 `http` Streamable HTTP），支持热增删、启停与重连，无需重启服务。
  - 全局已启用的 MCP 对聊天默认全部开启、对各 Subagent 默认全部关闭；聊天可通过 `GET/PUT /api/assistant/mcp` 独立开关，聊天路由型 Subagent（`sms`/`browser`）可通过 `GET/PUT /api/subagents/:id/mcp` 按需从同一全局列表启用指定服务，互不影响全局连接。
  - 全部 Subagent 使用同一套 `PATCH /api/subagents/:id { enabled }` 启停控制（同时作用于对话路由与后台调度），不再保留短信后台特殊拒收逻辑：`sms` 默认关闭，收到实时或历史短信上传（`POST /api/information/items` / `POST /api/information/archive/items`）时会自动开启。
  - 列表与详情接口严格脱敏：仅返回 `envKeys` 与 `headerNames`，绝不回传 `env` 或 `headers` 明文值。
  - 已连接 MCP 服务的工具以 `mcp__<server>__<tool>` 暴露给主聊天助手**直接执行**（不在主服务端二次弹出审批确认），运行步骤记录会自动记录 `MCP · <server>` 与脱敏工具名。

### 2026-11-27 — 工作区文件改为直接写入不弹窗审批；Web 搜索支持多源与 Jina Reader

- **影响端形态**：`all`
- **类型**：`behavior`
- **契约入口**：`/docs`「审批」「执行记录」
- **要点与接入端注意**：
  - 模型在 `workspace/` 内调用 `write`、`edit` 或子代理更新领域 `AGENTS.md` 时不再产生待审批事项，改为在沙箱边界与并发版本保护内直接落盘，并在 `steps` 时间线留痕；`skills.save`、建议提案以及后续外部高风险动作仍保留完整人工审批流。
  - `tools.web` 新增可选搜索源（`tavily`/`brave`/`searxng`/`jina`/`duckduckgo`）、Jina Reader 网页正文抽取及 HTTP/HTTPS 代理配置；工具入参与出参契约不变。
### 2026-11-27 — 操控页收敛为唯一 `/browser`：固定桌面视口，页面永不改写视口

- **影响端形态**：`rich-ui`
- **类型**：`breaking`、`behavior`
- **契约入口**：`/docs`「浏览器」（移除 `GET /browser/m` 与 `GET /browser/entry`；`GET /browser` 恢复为唯一操控页；`GET /browser/launch` 的 303 目标回到 `/browser`；HTTP/WS 业务协议均未变化）
- **要点与接入端注意**：
  - **唯一操控页 `/browser`**：桌面外壳（左侧工具抽屉 + 「📌 固定」常驻）+ 内建触控滚屏/拖动切换、双指捏合 `1x–4x` 页内缩放与原生中文输入条，手机横屏直接使用同一 URL；`/browser/m` 与 `/browser/entry` 已删除，指向它们的链接统一改回 `/browser`。
  - **视口是服务端全局状态，操控页只读**：页面不再提供任何视口切换/适配动作，打开即按服务端当前视口（默认桌面 `1280×800`）投屏并同步显示；需要改视口的接入端/自动化走 `PUT /api/browser/viewport` 或 WS `viewport` 消息（320–2560 收口），所有连接端与助手工具同步生效。自绘接入端请保持同样的方向性：UI 不自动改写共享视口，避免多端互抢视口形成拉锯。
  - **`frame_ack` 收到即回执**：自绘操控页应在二进制帧到达时立即回 `frame_ack`（解码/绘制与网络并行），不要等绘制完成再回——否则弱网下帧率会被往返时延拖垮。服务端侧流控不变：每连接 stop-and-wait（1 pending + 1 queued，未确认期间只保留最新帧）。

### 2026-11-27 — 浏览器改为附着模式（唯一模式）：服务端不再拉起 Chrome

- **影响端形态**：`rich-ui`、`webhook`（任何调用浏览器域的端）
- **类型**：`behavior`（对外契约路径不变，新增错误语义）
- **契约入口**：`/docs`「浏览器」（`/api/browser/*`、`GET /browser`、`/ws/browser`）
- **要点与接入端注意**：
  - **服务端不再拉起浏览器进程**：`tools.browser.executablePath` 配置项移除；`tools.browser.cdpUrl` 成为唯一浏览器运行方式（指向以普通命令行启动的 Chrome 调试端点，服务端仓库提供 `scripts/attach-browser-chrome.sh` 幂等拉起脚本）。未配置或目标 Chrome 未运行时，`/api/browser/*` 返回新错误码 `BROWSER_UNAVAILABLE`（HTTP 503，message 提示先拉起浏览器）。
  - **自愈语义**：附着目标 Chrome 被关闭/崩溃/自动更新重启后状态干净清理并报「无法附着浏览器」；Chrome 恢复后**下一次操作自动重附着**，服务端无需重启。接入端收到 503 后提示用户「启动浏览器再重试」即可，无需额外恢复逻辑。
  - **反风控收益**：浏览器本体是普通启动的 Chrome——`navigator.webdriver` 为 `false`、无自动化注入参数，启动指纹与日常 Chrome 一致；操控页与 Agent 工具协议完全不变。

### 2026-11-27 — 操控页工具抽屉可固定常驻；驱动页抑制原生右键菜单

- **影响端形态**：`rich-ui`
- **类型**：`feature`、`behavior`
- **契约入口**：`/docs`「浏览器」（`GET /browser` 操控页；WS 输入协议未变化——`pointerButton` 本就含 `left|middle|right`）
- **要点与接入端注意**：
  - **桌面端工具抽屉支持「📌 固定」常驻**：固定后抽屉成为常驻侧栏，画布让出左侧空间，导航/弹输入条/点画面不再自动收起；手动收起或断开解除固定。自绘操控页的接入端可参考该交互，也可维持纯自动收起。
  - **服务端会在所有驱动页抑制原生右键菜单**：CDP 投屏只捕获页面内容，右键弹出的原生菜单是浏览器 UI——帧流里不可见且会吞掉后续合成输入（表现为"右键没反应、画面卡死"）。现驱动在每页文档层 `contextmenu → preventDefault`（`addInitScript` + 挂载时 `evaluate` 补装）。**页面自定义 DOM 菜单不受影响**，右键事件照常派发；副作用是这台共享 Chrome 里的被驱页面对本地直接操作也不再弹原生菜单。WS 输入协议无需变化：自绘接入端直接发送 `pointer_down/pointer_up`（`button:"right"`）或 `click`（`button:"right"`）即可让自定义菜单页面正常工作。

### 2026-11-26 — 统一执行记录与步骤时间线（移除 `activity` 概念，新增 `GET /api/runs`，审批默认 24 小时过期）

- **影响端形态**：`all`（重点影响 `rich-ui`）
- **类型**：`breaking`、`feature`、`behavior`
- **契约入口**：`/docs`「执行记录」「工作区实时状态推送（SSE）」「审批」与「会话」（`GET /api/runs`、`GET /api/runs/status`、`GET /api/events`、`GET /api/approvals*`）
- **破坏性变更与新能力**：
  1. **移除 `activity` 概念**：
     - 下线 `GET /api/activities` 与 `GET /api/activities/:id` 端点；
     - `GET /api/events` 移除 `ready.activities` 字段与 `activity_updated` 事件；
     - `SessionStatus`（`session_status_updated` / `ready.sessionStatuses` / `/api/runs/status` / `conversation.lastRun`）移除 `activityId`；
     - 审批视图与查询（`ApprovalView`、`ApprovalResolution`、`GET /api/approvals` query）移除 `activityId` 字段与过滤参数。
  2. **每次运行自动记录与持久化步骤时间线（`steps`）**：
     - 每次对话与定时任务 run 的 `SessionStatus` 现均携带有序 `steps: RunStep[]`（包含 `tool`、`subagent`、`approval`、`file_commit` 客观步骤与脱敏摘要如搜索词/URL 路径/文件名/状态/简洁结果，普通无工具问答为空数组）；
     - 进行中由 `session_status_updated` 实时推送，完成后随会话 JSONL 永久保留；
     - **新增只读分页接口 `GET /api/runs?sessionId=...&limit=...&cursor=...`**：按 `startedAt` 倒序返回指定会话的进行中与历史运行记录（含 `steps`）。
  3. **写文件审批默认超时延长至 24 小时**：
     - `tools.writable.actionTimeoutMs` 默认由 `300000`（5 分钟）调整为 `86400000`（24 小时，配置上限 7 天）；等待审批期间继续保持不消耗 `runTimeoutMs`（10 分钟模型执行预算）。

### 2026-11-26 — 聊天断流改为后台续跑，新增重挂流 `GET /api/conversation/stream` 与 `lastRun`

- **影响端形态**：`all`（重点影响 `rich-ui`、`embedded-voice`）
- **类型**：`behavior`、`feature`
- **契约入口**：`/docs`「会话」（`POST /api/conversation/run`、`GET /api/conversation/stream`、`GET /api/conversation`）
- **要点与接入端注意**：
  - **聊天 SSE 断流不再取消服务端运行**：客户端调用 `POST /api/conversation/run` 提交消息并开始执行后，主动或被动断开该 HTTP 连接（切后台、锁屏、杀进程、网络切换）仅解除本次流订阅，服务端会继续在后台完成推理、工具与子代理调用并持久化历史。仅显式 `POST /api/conversation/stop`、单轮超时、会话重置/删除或服务关闭会取消运行。
  - **新增断线重挂流端点 `GET /api/conversation/stream?sessionId=...&runId=...`**：重连或回到前台时可按运行身份重新订阅正在执行的 AG-UI 聊天流；连接成功会先补发 `RUN_STARTED` 与当前轮已累积文本快照，再实时推送后续增量直到 `RUN_FINISHED` 或 `RUN_ERROR`。若运行已结束或不存在则返回 `404`，客户端改读 `GET /api/conversation`。
  - **`GET /api/conversation` 新增 `lastRun` 字段**：返回当前进行中或最近一次已结束运行的展示状态快照（`SessionStatus | null`），便于客户端冷启动后立即区分「仍在运行 / 已完成 / 已失败 / 已取消」（其中单轮超时在 `lastRun` 中记为 `status: "failed"`，并带超时提示文案）。
  - **用户消息落盘即发 `conversation_updated`**：本轮用户消息写入后即触发一次 `conversation_updated`，冷启动或另一端中途拉取历史可立即看到用户消息。

### 2026-11-26 — 浏览器操控页支持固定启动凭据 `tools.browser.viewerTicket`

- **影响端形态**：`rich-ui`
- **类型**：`feature`
- **契约入口**：`/docs`「浏览器」（`GET /browser/launch` 的 ticket query 语义扩展）
- **要点与接入端注意**：
  - **配置 `tools.browser.viewerTicket` 后出现固定启动链接**：`/browser/launch?ticket=<配置值>` 可重复使用、永不过期，每次访问照常签发新的 `HttpOnly` 浏览器会话 cookie 并 `303` 到 `/browser`，会话边界与一次性 ticket 完全相同（仅授权 `/api/browser/*`，不含 `viewer-ticket`）。适合书签、多设备收藏与自绘接入端的"固定入口"配置项。
  - **与一次性 ticket 并存**：`POST /api/browser/viewer-ticket` 的 10 分钟一次性 `launchPath` 语义不变；未配置固定凭据时行为完全不变。
  - **凭据强度提示**：固定凭据是局域网便利凭据（普通字符串比较，非加密秘密），任何持有链接者都可操控共享浏览器；接入端不得将其写入公开渠道或公网部署。

### 2026-11-26 — 浏览器操控页工具抽屉化：画布默认全屏

- **影响端形态**：`rich-ui`
- **类型**：`behavior`
- **契约入口**：`/docs`「浏览器」（`GET /browser` 操控页；HTTP/WS 协议均未变化）
- **要点与接入端注意**：
  - **工具栏默认整体隐藏**：顶部栏移除，画布占满全屏；「☰ 标签数」触柄（左上角）呼出工具抽屉——从左侧滑出，内含地址栏、导航、输入条、滚屏/拖动、文件与标签列表；点画面/遮罩/Esc/导航后收起（可「📌 固定」常驻，见上方 2026-11-27/同日条目）。
  - **一套外壳、一套协议内核**：操控页为桌面抽屉外壳，触控滚屏/拖动、双指捏合页内缩放与 IME 输入条内建于同一页面（手机横屏使用同一 URL）；自绘操控页的接入端可参考此模式，也可继续自定 UI，但请保持「不自动改写共享视口」与「`frame_ack` 收到即回执」约定（见 2026-11-27 条目）。

### 2026-11-25 — 彻底移除 `domain` 概念，统一收口为 `subagent` 并新增只读检视接口 `/api/subagents`
## 历史记录

已沉淀到接入指南或被后续版本替换的早期条目见[接入变更归档](archive/client-notes-20261122-20261125.md)。

- `GET /api/schedules` 提供工作区排期来源和权限。`GET /api/jobs` 继续查询可管理的会话任务，响应也包含 `source` 和 `access`。
