# AGENTS.md — Pi Muse 服务端

本仓库维护服务端核心、公共 HTTP/SSE 契约和同仓 `web/` 联调台。完整工作区同时遵守父目录 `AGENTS.md`，独立检出可从本文直接开始。开发流程见[开发协作指南](docs/agent-workflow-guide.md)。跨仓库诉求和留言用工作区 `client-requests.md` 协调，各接入端维护自己的代码。

## 目录与职责

| 路径 | 职责 |
| --- | --- |
| `src/index.ts`、`src/bootstrap/`、`src/config/` | 启动与退出、依赖装配、配置定义和校验。 |
| `src/modules/<name>/` | 按能力维护业务规则、存储、API、工具、Skill 与提示词，新模块从[功能模块开发指南](docs/capability-development.md)开始。 |
| `src/conversation/` | 聊天、会话、消息与反馈、pi 历史投影、运行状态及 AG-UI。 |
| `src/agent/` | SDK 装配、工具授权、Skill、MCP、Subagent 和模型追踪。 |
| `src/workspace/`、`src/approvals/`、`src/releases/` | 工作区文件与连接事件、审批、Android 更新镜像及各自接口。 |
| `src/notifications/` | 用户通知记录、投递与读取协议，见[用户通知开发规范](docs/notification-development.md)。 |
| `src/http/`、`src/storage/` | HTTP 宿主、鉴权与 OpenAPI 汇总，实例路径、SQLite 连接与迁移机制。 |
| `src/shared/` | 共用类型与工具。运行资源由所属能力或公共服务维护。 |
| `tests/{unit,integration,e2e,live,support}/` | 单元、集成、构建产物进程、真实模型测试及共享夹具。 |
| `web/`、`scripts/` | 服务端联调台与本仓维护脚本。 |
| `docs/`、`docs/manual/`、`docs-site/` | 工程文档、公共中英文手册正文、VitePress 站点配置。 |
| `.pi-muse/`、`dist/` | 默认本地实例目录与服务端构建产物。数据位置由 `src/storage/data-layout.ts` 定义。 |

新目录、脚本与 Markdown 使用 ASCII 小写 kebab-case。源码文件沿用相邻模块约定。保持测试与对应层级匹配。`config.example.json` 是配置样例，实际凭据和实例数据留在本地。

## 开发命令

在服务端仓库根目录执行。Node.js 与 pnpm 要求以 `package.json` 的 `engines`、`packageManager` 和锁文件为准。

| 命令 | 用途 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 按锁文件安装。 |
| `pnpm dev` | 监听源码，读取当前实例配置，默认 API 端口 `12330`。 |
| `pnpm build`、`pnpm start` | 编译、复制资源并生成版本指纹，再运行 `dist/index.js`。 |
| `pnpm typecheck`、`pnpm test`、`pnpm test:e2e` | 类型检查、单元及集成测试、构建产物进程测试。常规测试含模拟模型。 |
| `pnpm check` | 类型检查、测试、E2E、Web 构建和差异检查。 |
| `pnpm --dir web dev`、`pnpm --dir web build` | 启动或构建联调台，开发端口默认 `15173`。 |
| `pnpm dev:mock` | 模拟模型联调。 |
| `pnpm test:live --config <protected-config-path> --allow-live` | 用受保护的配置运行真实模型 runner。 |
| `pnpm docs:build`、`pnpm docs:dev`、`pnpm docs:preview` | 构建、开发或预览文档站。 |

启动与配置见[开发指南](docs/development.md)，单用例、测试边界、真实模型参数和临时实例见[测试规范](docs/testing.md)。

## 架构与安全边界

- 服务端是单进程、单用户、单一助手和多会话的模块化单体。`src/bootstrap/create-service.ts` 装配共享 repository、模型 runtime 和调度器。各能力通过 `src/modules/catalog.ts` 登记，模块声明由 `src/modules/contract.ts` 校验。各能力的 `domain/` 持有规则与 ports，HTTP、Agent 工具和后台流程调用相同的业务服务。`pnpm check` 校验登记、依赖边界、资源和 HTTP 契约。
- pi `createAgentSession` 执行模型轮次，`SessionManager` 与 JSONL 持有聊天正文、附件和工具历史。`src/conversation/sessions/` 管理公开 `sessionId`，`src/conversation/domain/` 协调运行，`piSessionId` 标识当前绑定历史并随重置变化。助手配置、技能、记忆与文件全局共享，定时任务按会话归属。
- 专职 Subagent 在 `src/agent/subagents/catalog.ts` 注册，由 `src/agent/subagents/runner.ts` 以独立内存会话执行。所属模块维护角色定义。启停由 `src/agent/subagents/` 管理，MCP 声明与连接由 `src/agent/mcp/` 管理。运行权限从实际配置和父轮授权收窄。业务状态写入所属 repository，进入 `main` 历史的通知可供主聊天读取。
- 产品模型无 Shell。模型的 `workspace/` 读写保留路径、符号链接、内容及并发版本检查，直接落盘并记录执行步骤。`skills.save` 和受控动作保留完整不可变预览、逐次审批与版本绑定。手动 HTTP 文件写入使用显式用户确认，保存规则遵循对应契约。
- 模型 Key 仅留受保护配置和内存。错误进入模型上下文、日志和会话前脱敏。保留 SSRF、私网显式例外和工具权限校验。关闭先停止执行源、拒绝新工作，再取消运行和等待清理。结果未明的写入先回读状态。
- 聊天 AG-UI 流与 `/api/events` 通知流独立。协议修改同步契约、契约测试及同仓 `web/` 调用方。接入影响记入[接入须知](docs/client-notes.md)，跨端长期行为更新[客户端接入指南](docs/client-integration-guide.md)。
- 同一能力对所有模型使用统一的提示词、工具契约和业务规则。模型输出异常按[模型无关的提示词与工具契约](docs/capability-development.md#模型无关的提示词与工具契约)排查和修复。
- 开发或修改到期触发、排期管理、后台执行、用户通知或投递渠道时，先读并遵循[定时任务开发规范](docs/scheduled-task-development.md)和[用户通知开发规范](docs/notification-development.md)中适用的规则。跨能力接入时同时核对两份规范。
- 开发有独立视图的模块时，参照[日程的跨端实现](docs/capability-development.md#有独立业务视图的能力)。聊天回复展示这类业务记录时，按[聊天业务引用](docs/capability-development.md#聊天业务引用)提供结构化引用，由会话层绑定到消息。

## 专项文档与完成要求

| 涉及范围 | 入口 |
| --- | --- |
| 架构、持久化、提示词与模型执行 | [架构](docs/architecture.md)、[能力模块开发规范](docs/capability-development.md)、[SQLite](docs/sqlite-storage.md)、[pi 复用](docs/pi-reuse.md)、[提示词](docs/prompts.md) |
| 专职 Subagent | [Subagent 开发](docs/subagent-development.md) |
| HTTP/SSE 与接入 | [API 开发](docs/api-development.md)、[客户端接入指南](docs/client-integration-guide.md) |
| 工程文档与公共手册 | [文档编写指南](docs/agent-documentation-guide.md) |
| 品牌与形象 | [品牌资源](docs/assets/brand/README.md)、[默认八态形象包](docs/assets/brand/companion/README.md) |
| 计划与历史 | [backlog](docs/backlog.md)、`docs/archive/` |

代码变更运行 `pnpm check` 并覆盖对应回归。服务端新业务功能须使用当前真实后端和外部模型端到端验收，在实际浏览器核对 `/docs` 渲染和 `/openapi.json` 语义，涉及工具报文或审批展示时同验 `web/`。因客观阻塞无法完成时说明原因并标记实现待验收。接入端设备验收由各端负责。

同一任务更新受影响的契约、工程文档和配对手册，清理失效说明。纯工程文档检查差异、路径、命名、命令与规则一致性，手册或站点改动按文档指南构建。Git 收尾依[开发协作指南](docs/agent-workflow-guide.md)执行。用户明确要求提 Issue 且 `.claude/skills/create-issue/SKILL.md` 存在时，使用该项目技能。发布前展示内容并请用户确认。
