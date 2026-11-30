# 架构规范与新能力接入

本项目是单进程、单用户、单业务模型、单一助手身份的模块化单体。公开会话是隔离聊天上下文的单位，不是独立助手身份。代码实现、模拟回归、真实模型、页面与原生客户端验收分别报告，不把源码更新当作部署或发布。

## 功能迭代基线

新入口复用同一套文字会话接口，统一以 `sessionId` 选择上下文。接入渠道只负责输入输出；语音转写、设备事件转成文字等留在调用方。主会话是默认入口，也是用户显式保留任务时的接收会话。

新增业务先按[能力模块开发规范](capability-development.md)确定归属与公开入口。客户端接口、助手工具和后台流程共用同一个业务服务；会话、审批和连接通知等机制由宿主统一提供。接入后检查停止、重试、重启和多端回读。

| 能力 | 归属与接入方式 |
| --- | --- |
| 当轮委派 | 沿用父轮的会话、权限与取消边界，结果回父轮 |
| 定时任务或独立检测 | 按排期登记独立执行，由执行方管理运行和可选输出 |
| 后台内容领域 | 以独立规则、存储和提示词注册到领域注册表；协作工具只暴露明确的读、写与查询接口 |
| 助手偏好 | 写入对应全局配置 owner；所有普通会话下一轮读取同一事实 |
| 客户端界面 | 业务写入走 REST，聊天流归会话，通知流归连接；结果未明先回读，再决定下一步 |

## 职责边界

| 位置 | 职责 |
| --- | --- |
| `src/index.ts` | 配置、监听、信号退出 |
| `src/bootstrap/create-service.ts` | 唯一 repository、服务、模型 runtime、调度器和关闭流程 |
| `src/modules/<name>/` | 业务规则、存储、API 与 Agent 入口按业务归属 |
| `src/conversation/` | 聊天与会话、消息反馈、运行状态、历史投影与 AG-UI |
| `src/agent/` | SDK 装配、受控工具、系统提示词装配、Skill、MCP、Subagent、模型追踪 |
| `src/workspace/`、`src/approvals/`、`src/releases/` | 分别维护文件与连接事件、审批、Android 更新及各自接口 |
| `src/storage/` | 实例路径、SQLite 底座、迁移账本、原子文件写入 |
| `src/http/` | Hono 宿主、中间件、鉴权、端点汇总与自动文档 |
| `web/` | 同仓库接口联调台，不是原生移动产品 |

使用函数式工厂和显式依赖注入，不引入厚重 DI、通用事件总线或第二套执行循环。相同业务文档必须共用一个 repository 和写队列。依赖方向由 `tests/unit/dependencies.test.ts` 检查。

## 状态所有权

- 实例全局：模型配置、SOUL/USER、长期记忆、目标、助手指令、技能资产及开关、浏览器、短信、日程、MCP、Dream 和唯一工作区。
- 公开会话：元数据、pi JSONL（含运行步骤时间线）、消息反馈，以及定时任务与审批的来源归属。
- 单次运行：active run、取消信号、临时工具装配与当轮审批授权。新运行不能继承旧审批。
- 客户端：服务器地址、Session Token 与本地 UI 草稿；不保存模型 Key，也不是业务事实来源。

pi `createAgentSession` 是执行循环唯一实现；`SessionManager`/JSONL 是正文、附件与工具事实唯一权威。业务反馈、信息条目、任务状态不是第二份聊天历史。

## 会话与执行生命周期

`main` 首次启动创建、永久常驻、标题固定为“默认会话”，不可删除，可重置。专题会话由服务端生成 UUID，缺省标题“新会话”。列表中 main 第一，其余按更新时间倒序。公开 `sessionId` 与内部 `piSessionId` 始终区分。

`SessionHub` 每个公开会话只缓存一个协调器，初始化 Promise 也缓存。短生命周期锁串行协调任务来源绑定、重置与删除；运行锁只属于该会话。不同会话上下文独立，可并行运行。缓存回收只处理闲置且无运行/引用的专题会话；main 不回收。

- 读取、迟到 Stop 或删除后的请求不得创建或复活会话。
- reset 取消运行/审批、清空 JSONL 与消息反馈、生成新 pi 身份；保留公开 id、标题、定时任务与全局助手配置。
- 删除专题会话前确认任务清单。持久化删除意图后关闭旧引用，清理目录与反馈，并按选项删除任务或转到 `main`；部分完成的删除在启动时恢复。
- 取消不回滚已完成副作用；写入结果未明先读取状态，不自动重放业务操作。

## 提示词与技能

全局提示词维护在 `src/agent/prompts/templates/`，专属提示词跟随所属服务。构建将模板复制到 `dist/` 内的对应位置，源码和构建运行使用同一路径规则。模板保持英文，资产索引见[提示词目录](prompts.md)。

主对话每轮装配顺序是 `src/agent/prompts/templates/base.md`、本轮实际工具说明与主聊天开放路由的专职 Subagent 清单 `src/agent/prompts/templates/subagents.md`、SOUL、USER、共享助手 `workspace/assistant/AGENTS.md`、memory 检索说明。助手指令在各聊天会话每轮重读，不能扩大工具权限。短信专职 Subagent 读取本领域 `AGENTS.md`。全部 4 份工作区托管文档（`workspace/assistant/{SOUL,USER,AGENTS}.md` 与 `workspace/subagents/sms/AGENTS.md`）均支持在文件最顶部使用 YAML Frontmatter `include:` 引用 `workspace/` 内相对路径的纯文本文件（读写 API 保持原文不拍平，并在 `/api/assistant/instructions`、`/api/information/preferences` 与 `/api/subagents/:id` 附带只读 `includes` 诊断数组；注入模型前按当前文件所在目录实时展开，最多 5 层嵌套与 60,000 字符上限，环路/重复自动去重，缺失或越界静默跳过；AI 归纳习惯绝不解析 `include:`）。

技能资产全局共用，开关全局保存并绑定 `source/name`；默认值只来自随服务端发布的内置清单 `src/agent/skills/defaults.json`，通用与自建来源一律默认关闭，最终装配以手动选择优先。目录优先级为实例 `DATA_DIR/assets/skills/` > 内置技能 > 服务端用户 `~/.agents/skills/`，来源在目录、维护视图和 HTTP 清单中一致；关闭不回退，同名新来源不继承旧选择。复用 pi loader 解析标准 SKILL.md，不写私有技能 config，也不发现个人 CLI 的其他配置、扩展或凭据。通用技能目录只读，入口链接规范化为真实技能根，内部链接与超限正文拒绝；共享脚本/extension.ts 不执行。自有可信扩展仍是服务端代码，路径 guard 不是操作系统沙箱。只有本轮启用技能的精确 SKILL.md 与支持的文本资源可作为 read 的额外只读例外；不扩大目录、代码或配置访问。专职 Subagent 默认零继承主聊天技能，只加载自身静态绑定的能力。

### 内置技能接入约定

- **技能只描述用法**：内置 Skill 是随服务端发布的 Agent 指南，说明已有工具何时用、如何组合以及怎么处理结果。一个 Skill 可指导使用一个或多个工具，不必新增工具，也不负责提供 HTTP 接口、存储数据或运行调度。
- **需要客户端使用时，再提供配套业务模块和接口**：业务模块持有数据和规则；客户端走鉴权 REST API，助手走工具，后台调度直接调用业务模块。它们各自只暴露所需操作，共用校验和写入逻辑。HTTP 契约由服务端维护，不挂在 `/api/skills` 下，也不经模型转发。定时任务的工具入口是 `schedule`，客户端接口是 `/api/jobs`。
- **注册与授权**：`SKILL.md` 的 frontmatter 声明稳定的 `name` 和适用场景 `description`。能力模块在 `capability.tools` 声明工具、Skill 和提示词，宿主从[能力登记表](../src/modules/catalog.ts)装配。共用 Skill 在[技能目录](../src/agent/skills/builtin-skills.ts)声明。绑定关系由服务端代码控制。服务可用、用户技能开关和运行角色都满足时，才装配受该技能控制的工具；子代理默认不继承。是否暴露工具与操作本身的校验、权限及审批是两道独立检查。
- **上下文**：向模型提供当轮可调用工具的简明描述和参数定义，以及可用技能的名称、简介与文件位置。匹配时按需读取 `SKILL.md` 中的详细规则和示例，业务记录则通过工具查询。按需读指南不等于按需注册工具，不默认引入 `tool_search`。服务端工具与业务层必须自行校验输入和执行条件，不依赖模型先读指南。
- **开关范围**：关闭技能只影响由它提供的助手入口，不删除业务数据、不关闭 HTTP 接口，也不取消已经安排的后台工作。业务停用与取消必须通过各自的显式操作。新技能达到可用条件后才登记资产和发布默认值；未实施能力只放 [backlog](backlog.md)，不进入运行时技能目录。

## 日程、待办与提醒

`src/modules/agenda/` 持有统一事项、提醒状态、SQLite 迁移、HTTP 契约、调度器和专职角色。客户端写入、聊天工具和到期补扫使用同一个服务。事项事务完成后通过连接级 `agenda_updated` 通知回读。聊天回执随运行输出并写入所属聊天历史，点击卡片按事项 ID 读取当前值。

## 用户通知

`src/notifications/` 统一维护用户应收到的通知、跳转目标、已读和渠道投递状态。业务模块持有执行与触发事实。会话历史、应用内提示与系统通知可以共享一条记录的身份。`/api/events` 发送变更信号，鉴权 HTTP 接口提供详情与游标补读。通知类型和渠道接入见[用户通知接入](notification-development.md)。

## 统一 Subagent 架构与管理

全仓统一为**「唯一底层执行内核 + 唯一上层专职 Subagent 注册中心」**，不再并存动态聊天角色文件与独立 `domain_agent` 目录：

- **底层唯一内核（`src/agent/subagents/runner.ts`）**：`runSubagent` 与结构化薄封装 `runStructuredSubagent` 坚持默认零权限（Deny-by-default），每次执行创建独立 `SessionManager.inMemory`，纯函数语义（无跨次聊天上下文，仅在单次执行周期内持有独立内存会话记录），不落盘、不创建会话目录、不发现个人 CLI 资源，硬拦截 `bash` 与递归 `subagent`，统一管理超时、`AbortSignal` 取消、错误脱敏、`modelTrace` 与资源释放。
- **上层统一注册中心（`src/agent/subagents/domain/` + `src/agent/subagents/catalog.ts`）**：各业务模块定义自己的专职角色和资源，声明支持 MCP 的聊天型 Subagent 可配置 MCP，`catalog.ts` 显式汇总后由 `create-service.ts` 注册，当前内置 5 个专职 Subagent：
  - `sms`（`chat` + `background`）：后台实时/归档/简报筛选 + 主聊天路由查短信与修改 `workspace/subagents/sms/AGENTS.md`（经父运行的工作区权限及版本检查）。
  - `browser`（`chat`，`parallelAllowed: false`）：独占共享真实 GUI Chrome，执行多步网页浏览、交互与信息提取，遇登录或验证码发起人工接管；在 `parallel` 模式下直接拒绝以防抢占同一桌面窗口。
  - `habits`（`background`）：后台定期归纳各领域未消化用户反馈样本为长期行为习惯。
  - `dream`（`background`）：后台定期整理主会话增量消息并提出笔记变更提案。
  - `agenda`（`chat`）：对持久化事项查询、修改、完成和管理提醒，客户端与调度器直接访问同一业务服务。
- **主聊天统一路由**：主聊天默认开放 `subagent` 工具（支持 `single` / `parallel` / `chain`、`{previous}` 占位、最多 8 项 / 4 并发），按已启用 `chat` Subagent 清单直接路由专职任务，不再维护旧编程风角色（`scout / planner / reviewer / worker`）或独立 `domain_agent` 工具。父 Stop、超时、会话重置/删除和关闭传播取消并等待子执行收尾，失败不自动重试；客户端断开聊天 SSE 仅解除流订阅，不会取消父运行或子执行。
- **接入端检视与管理**：`GET /api/subagents` 和 `GET /api/subagents/:id` 提供状态、触发模式、提示词、用户规则及能力。统一启停通过 `PATCH /api/subagents/:id` 管理，支持 MCP 的聊天型 Subagent 可独立选择 MCP 服务。Agenda 在单次执行中直接装配全部固定工具，MCP 绑定接口拒绝修改该角色。

## 消息与反馈

正文和消息身份来自 pi branch；展示读取完整权威历史，不用压缩摘要替换 UI 历史。图片附件从同一条 pi user message 的 image blocks 恢复，文本附件作为不可信数据进入该条请求，不创建工作区附件库。

反馈绑定公开会话、pi 会话和消息 id，在 `main.sqlite` 独立记录原始反应/收藏（`saved`）/评论事件并同步索引状态视图，不追加到 JSONL、不改变聊天 revision。喜欢/不喜欢互斥且可撤销，收藏可独立开关，评论 trim 后 1–4000 字符；支持按 `saved` 与 `reaction` 条件查询消息反馈列表（`GET /api/sessions/:sessionId/messages/feedback`）。当前生成消息和工具结果不可反馈。reset 与删除会话清理对应反馈；旧 pi 身份返回冲突，不把反馈迁移到新历史。底层统一记录全部行为事件，具体下游业务可按需消费（当前信息偏好从通知反馈提取 reaction/saved/comments 样本）。

## 领域业务与通用习惯引擎（短信、Dream）

短信业务模块持有自己的持久化数据、用户指令文件 `workspace/subagents/<id>/AGENTS.md` 与通用行为习惯引擎；AI 执行与主聊天交互统一由对应的 `sms` 专职 Subagent 承载：

- **指令写入**：设置页与工作区文件页共享各领域的 `workspace/subagents/<id>/AGENTS.md` 原文（字段名统一为 `instructions`）。主聊天路由至 `sms` Subagent 修改规则时，使用父运行提供的工作区写入能力，保留权限与版本校验。
- **后台技能彻底剥离**：聊天 `SKILL.md` 与全局技能开关只服务主聊天会话；后台 Subagent 绝不注入主聊天技能、也不读取 `workspace/assistant/AGENTS.md` 或全局 `memory.md`，只依赖各自模块提供的系统提示词、独立用户 `AGENTS.md` 与通用习惯引擎维护的长期习惯条目及未消化反馈热缓冲。
- **通用习惯定期归纳与热缓冲（`src/modules/habits/`）**：跨领域管理长期行为习惯（`habit_items`，每领域上限 50 条、每条 `<= 300` 字、支持用户手动通过 `/api/habits/:subagentId` 增删改且不写用户 `AGENTS.md`；`GET /api/habits` 列举全部已注册领域摘要，`GET /api/habits/:domain` 附带 `name`、`summary` 与活跃待归纳 `pendingSignals` 明细）与按递增 `seq` 游标追踪的原始反馈热缓冲（`habit_signals`）。达到每领域 5 个去重活跃反馈目标、固定 2 小时周期或手动触发 `POST /api/habits/:domain/consolidate` 时，受限 `habit-runner` 增量输出 `add/edit/delete` 并在成功校验后原子推进 `cursorSeq` 与清理已消化样本；模型失败、取消或并发手工修改均受游标与乐观版本保护，绝不丢弃未消化反馈。未及归纳的近期反馈通过热缓冲即时进入下一轮领域推理，彻底避免仅截断保留最近 10 条导致的规则遗忘。
- **通知与主聊天可见性**：每个业务自行决定输出形态：重要短信提醒与归档简报推送到主聊天窗口。推入 `main` 会话的通知携带显式 `subagentId`（仅允许 `source === "notification"` 且存在 `notificationId`），不额外触发一轮主聊天模型；凡已进入主聊天窗口的消息均对主模型直接可见，不再对主模型隐藏过滤。

短信是一条全局信息管线（`src/modules/information/`），启停状态由统一的 Subagent 配置（`DATA_DIR/state/subagent-settings.json`，与 `/api/information/settings` 双向同步）管理，默认关闭，在收到实时或历史短信上传时自动开启，系统提示词采用默认静默（Default-Silent）基线与四级优先级（`用户 AGENTS.md` > `近期未消化反馈热缓冲` > `已归纳长期习惯` > `默认静默基线`），严格分离两条通道并共享同一套用户指令（`workspace/subagents/sms/AGENTS.md`）与通用习惯引擎（`sms` 域）：1）日常实时单周期（`queue=realtime`）：接入后经 O(1) 索引查询到期或手动触发（`POST /api/information/runs` 支持 `{}` 或 `{ retryFailed: true }` 重试失败条目），单轮判定（`submit_information_result`）落库后直接推送主对话；多条目批次被上游内容安全审核（`MODEL_CONTENT_REJECTED`）拒绝时自动二分隔离，仅真正触发审核的条目失败，其余条目正常处理；2）历史批量归档（`queue=archive`）：通过 `/api/information/archive/*` 独立导入并显式运行，与实时调度彻底隔离，逐批向通用习惯库增量提交 `habitOperations`，多条目批次被上游内容安全审核（`MODEL_CONTENT_REJECTED`）拒绝时同样自动二分隔离毒丸条目；当归档队列 pending=0 且不再存在非审核类失败（瞬时故障、`INVALID_MODEL_RESULT` 等仍阻断并等待 `retryFailed`）时，通过 `submit_information_briefing` 至多推送 1 条 <= 1200 字简报，其中自然告知被审核跳过的条目数（`skippedCount`，不泄露内部字段名）。仓储层采用 `main.sqlite` `sms` v4 直接 SQL 定向查询/事务（含 `idx_sms_items_queue_status`、`idx_sms_items_accepted`、`idx_sms_runs_started`、`idx_sms_decisions_item` 四组索引），归档 run 的 `started_at`/`finished_at` 单调推进以保证波次边界确定性，列表/详情接口直接投影 `decision` 与 `reason`，并在每轮收尾按有界保留上限自动清理历史（始终保留待处理/运行中/失败条目）。专题会话不接收通知，silent 或失败不制造通知；disable/reset/shutdown 取消未落盘投递，已落盘通知不回滚。

Dream 是实例全局服务：系统整理提示词与不可覆盖安全规则统一托管在仓库 `src/modules/dream/agent/prompts/`（无运行时数据目录覆盖），游标按来源会话在数据库保存，待决项全局管理。整理用受限内存 pi 轮；条件写入核对读取版本，不覆盖用户并发编辑；失败/部分成功不推进对应游标。来源已删除时不得借待决项重建会话。周期固定两小时，忙会话跳过，不自动重跑失败模型轮。

## 定时任务与执行记录

定时任务按公开会话 ID 归属，缺省使用 `main`。排期推进和后台执行登记在同一 SQLite 事务完成。执行服务按运行 ID 打开独立的内存 pi 会话，沿用模型、工具和审批规则。会话历史通过单一写入入口追加执行结果，按运行 ID 幂等并核对历史代次。会话消息和主动通知由任务分别选择。重启恢复尚未开始的已登记执行和待写回结果，中断的模型与工具执行由用户核对后手动重试。

每次运行的客观步骤时间线（`steps`，包含工具调用、子代理、人工审批与文件提交的脱敏摘要）与最终运行状态随会话保存在 JSONL custom entries 中，不建立第二份活动层或额外的活动工具；Stop、错误、超时和取消如实保留终态。观察器不输出原始工具参数、正文、SQL、思维、凭据或内部诊断。

## 文件工具与审批

唯一文件根是 DATA_DIR/workspace/，所有会话与子代理共用。相对目录名只作普通路径，不存在第二个根或前缀映射。拒绝绝对路径、父目录跳转、反斜杠、根/中间/目标符号链接；逐段 lstat 并复核物理边界，读普通文件使用 no-follow。递归查询不跟随链接。

模型永不获得 bash。工作区 `workspace/` 内的 `write`/`edit`（含领域 `AGENTS.md` 更新）保留路径与符号链接边界、UTF-8/体积校验与并发版本检查，直接原子写入落盘并在运行步骤时间线留痕，不再阻塞人工审批。`skills.save` 及后续外部系统写入等受控操作仍登记完整 before/after、版本与过期时间并经人工二次审批，拒绝、过期、取消或版本变化均不提交。

手动 HTTP 文件操作仍在客户端展示并确认后提交，不生成模型审批，也不受限于模型写入规则。所有入口共用逐物理路径提交队列；写入前复核路径与版本，临时文件原子替换并回读校验，不截断旧文件。文件操作结果未明必须先回读。

## 数据布局与校验

路径唯一来源是 `src/storage/data-layout.ts`。唯一工作区 `workspace/` 保存全局 `assistant/{SOUL,USER,AGENTS}.md`、`subagents/sms/AGENTS.md` 与 `files/`；全局状态目录 `state/assistant/` 保存 `memory.md`、`identity.json` 与 `skill-overrides.json`；`sessions/index.json` 与 `sessions/<sessionId>/history/` 保存各会话元数据与 JSONL；默认业务库 `state/main.sqlite` 保存定时任务、审批记录、短信、通用用户习惯、Dream 与消息反馈行为数据。存储边界与判据见 [SQLite 存储约定](sqlite-storage.md)。

SQLite 表和字段采用 snake_case，领域表以模块名前缀区分，迁移版本单独登记。反馈、评论、短信条目、批次和决定关系化保存，不以整份 JSON 文档替代关系表。保持原始业务 ID、顺序、时间及删除语义。数据库内更新使用短事务，不在 SQL 事务内等待模型、网络或人工决定。

`database` 是共享的业务数据工具，可自主查询、写入、建表、改列和删表，无库/表角色或逐次 SQL 审批；当前唯一托管库是 main。它不是任意文件或代码执行接口：库位置由宿主管理，不借 SQLite 扩展、外部文件附加或文件输出绕过工作区与文件审批边界。数据库结构被直接改坏时应如实失败，不自动重建成空库。同步 SQL 已执行/提交的副作用不因稍后取消而回滚，不宣称 AbortSignal 能中断任意正在运行的 SQLite 语句。

仅 ENOENT 可初始化默认值，损坏 JSON、非法字段、未知结构与其他 I/O 错误必须报错，不过滤坏条目或静默置空。文件写入使用同目录独占临时文件、受保护权限与 rename；单进程串行读改写。新布局不读取、转换、迁移或删除旧实例数据；正式实例处理另行授权。

SQLite 的连接所有权、模块命名、当前表语义与演进边界见 [SQLite 存储约定](sqlite-storage.md)。

## 助手形象

「助手形象」是实例全局的展示资产，不创建业务助手身份、不进入模型上下文，也不向模型装配修改工具。服务端入口由 `/docs` 的「助手形象」分组提供；客户端只消费鉴权接口，不能以图片 URL 泄露 Token。

`DATA_DIR/assets/companions/<id>/` 保存可选 `manifest.json` 与八个固定状态 PNG；缺省清单使用目录 ID 作为名称。feature 持有类型、校验、完整性与版本规则，唯一服务队列串行所有读写；storage adapter 逐级 lstat 拒绝容器、包、清单和图片符号链接，no-follow 有界读取，原子替换有效文件。GET 不新建目录；坏清单、坏图和不完整包只进入 diagnostics，不静默删除或覆盖。允许 HTTP 分步保存元数据与图片，全部有效后才出现在可用列表；version 绑定规范化清单内容与八个 PNG 字节。用户显式 DELETE 才删除整个包，且拒绝包内链接。具体请求和错误从 contracts 自动生成，不另维护接口表。

## 外部网络、浏览器与凭据

外网请求保留 DNS/SSRF/固定 IP/逐跳重定向/超时/大小/取消防护。私网仅显式配置例外（或管理员显式配置的自有 SearXNG 实例地址），其他边界不变。Web 适配层按职责拆分为底层安全 HTTP 通道（`src/modules/web/provider/http-client.ts`）、可插拔 `SearchSource` 注册表与多搜索源（`src/modules/web/provider/search/`）及网页正文抓取（`src/modules/web/provider/fetch.ts`）：`tools.web.search` 支持 `auto` / `tavily` / `brave` / `searxng` / `jina` / `duckduckgo` 并支持后续通过注册表扩展新搜索源；`tools.web.fetch` 默认对公网非纯数据、无凭据/鉴权参数 URL 优先经 Jina Reader 转为干净 Markdown，失败时无缝回退本地抽取；可选 `tools.web.proxy` 通过 HTTP/HTTPS 代理发起外网请求（仍前置公网域名校验）。页面、RSS、附件和外部工具内容均是不可信数据。

标准 MCP（stdio 与 Streamable HTTP）配置持久化在实例目录 `DATA_DIR/mcp.json`（标准 `mcpServers` 形状），通过 `/api/mcp/servers*` 鉴权接口进行热增删改、启停与重连。`env` 与自定义 `headers` 明文值只留在服务端安全配置文件与内存，回读接口只返回键名集合；MCP 工具按 `mcp__<server>__<tool>` 暴露给主聊天模型直接执行并在运行步骤记录留痕（不在主服务端另弹二次审批），返回文本统一携带不可信外部数据标记。全局声明的所有已启用服务对主聊天默认全部开启，主聊天可通过 `GET/PUT /api/assistant/mcp`（持久化于 `DATA_DIR/state/assistant/mcp-overrides.json`）独立开关而不影响全局连接；专职子代理默认不继承外部 MCP，聊天路由型 Subagent（如 `sms`、`browser`）可通过 `GET/PUT /api/subagents/:id/mcp`（持久化于 `DATA_DIR/state/subagent-mcp-overrides.json`）按显式允许清单从同一全局目录选用。

浏览器全局复用唯一、懒附着（附着模式为唯一模式，服务端不拉起浏览器进程）的可见 Chrome；受保护 profile/downloads 不进入工作区。模型不获得任意 JavaScript evaluate、cookie、localStorage 或密码。HTTP/WS 与浏览器工具共享同一服务；ticket、鉴权、帧背压与生命周期按生成契约执行。

模型 Key 只留受保护配置与内存，不写日志、客户端、auth 文件或 JSONL。模型/工具诊断在进入上下文和持久化前脱敏。trace 是旁路记录，过滤已知 Key、鉴权头与上游 URL 细节，失败不影响执行；不进入模型上下文。

## HTTP 与生命周期

`src/http/contracts/endpoints.ts` 是端点唯一清单，schema 同源生成 OpenAPI 与 Scalar。聊天执行流和全局通知流分开：连接断开仅解除对应流订阅，聊天运行继续执行。连接 ready 是恢复漏通知的同步边界。已提交的聊天、定时任务回复、通知和重置使对应历史失效；会话创建、改名和删除使目录失效；短信与通用习惯引擎状态变更通过 `subagent_updated`（`{ instanceId, subagentId, scope }`）按领域和作用域定点失效。客户端读回权威数据，并按会话与运行代次屏蔽迟到结果。

初始化先校验/校准所有持久域，再启动调度。关闭同步关门、停止执行源和长连接、取消运行，等待已接纳 HTTP/副作用/通知收尾，最后关闭浏览器与追踪代理；清理幂等，单项失败不跳过其他资源。HTTP 不另建 writer、scheduler 或模型 runtime。

新能力先明确事实所有权、权限、审批、取消与失败语义；补契约与回归，执行[测试规范](testing.md)和[API 开发规范](api-development.md)。真实验收与文档页面缺失时明确标待验收。
