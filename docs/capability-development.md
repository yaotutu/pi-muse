# 服务端能力模块开发规范

服务端按职责组织。业务能力集中在 `src/modules/`。聊天、Agent 执行、工作区和审批也各自拥有目录，适用同样的归属规则。客户端 API、工具和后台流程共用所属能力的业务服务。

## 目录与依赖

以现有目标能力为例：

```text
src/modules/goals/
  index.ts                 # 导出 capability 声明
  domain/                  # 领域规则、数据类型和 repository port
  storage/                 # 目标的 SQLite 表、迁移和 repository
  http/                    # 路由、schema 和端点定义
  agent/                   # 工具、技能绑定和专属资源
    goal.ts
    skills/goal/SKILL.md
    prompts/goal.md
```

- 按实际用途设置子目录。天气、网页查询等能力可以只提供工具。独立的 Skill 可以指导助手使用已有工具。
- `domain/` 维护业务规则及依赖端口。它可使用其他领域的公开接口和共用类型，Hono、pi SDK、具体数据库、文件系统与宿主装配留在外围。测试见 `tests/unit/dependencies.test.ts`。
- `index.ts` 导出 `capability`，用 `satisfies Capability` 校验，在 `src/modules/catalog.ts` 登记一次。每个模块声明 `id` 和服务工厂。HTTP、工具、专职角色、SQLite 和后台任务按实际入口声明。
- 生产代码从模块 `index.ts`、`domain/` 或独立的 `http/*-contract.ts` 取得公开接口。跨端共享的 HTTP 契约保持可独立加载。HTTP 和 Agent 适配器通过宿主传入的服务读写业务数据。
- 重构时同步调整调用方，直接使用所属模块的新入口。删除被替换的入口、别名和转接层。
- 测试在 `tests/{unit,integration,e2e,live}/` 对应层级目录下按能力命名，沿用现有发现方式。测试可以直接访问模块内部文件。

## 宿主装配

| 接入面 | 所属能力维护 | 宿主维护 |
| --- | --- | --- |
| REST、SSE | 路由、schema、端点说明、业务投影 | 挂载顺序、鉴权、协议错误和 OpenAPI 生成 |
| Agent 工具 | 工具名、参数、结果、执行、适用 Skill 及提示词 | 显式注册、名称冲突检查、服务可用性、角色和开关裁剪 |
| Skill、提示词 | `agent/skills/<name>/SKILL.md`、`agent/prompts/` 下的专属资源 | 构建发布、内置技能登记、来源绑定和默认值 |
| 存储、调度和通知 | 表与迁移定义、业务时间与状态、幂等和通知内容 | SQLite 连接、统一启动与停止、连接事件分发 |
| 专职 Subagent | 本领域 `agent/subagent.ts` 的角色定义和专属工具 | 显式角色目录、统一内存执行、权限、取消和管理 API |

[`Capability`](../src/modules/contract.ts) 定义模块入口。HTTP 同时提供路由工厂和端点契约。工具声明名称与执行工厂，可附带 Skill 名称、资源目录及提示词。SQLite 同时声明迁移和 repository 工厂。后台工厂必须返回 `start()` 与 `close()`。

[`catalog.ts`](../src/modules/catalog.ts) 是唯一的能力登记表。宿主从同一份声明挂载 HTTP、生成 OpenAPI、装配工具与专职角色、加载技能和汇总迁移。`src/bootstrap/create-service.ts` 按依赖顺序实例化服务，把同一实例交给 HTTP、工具与后台入口。编译器检查每个已登记模块都完成服务装配，以及每个后台入口都进入统一启停列表。

Skill 是给助手的用法指南。模型在工具描述和参数定义之外，会收到已启用 Skill 的名称、简介和文件位置，按需读取正文。关闭 Skill 只移除它控制的助手入口。REST、业务数据和已安排的后台工作由各自的业务服务管理。工具是否可见、操作是否授权和是否需要人工审批分别校验。

技能和提示词随所有者维护。引用提示词时使用相对于 `src/` 的真实文件路径。模块 Skill 随 `capability.tools` 声明，共用 Skill 在 [`builtin-skills.ts`](../src/agent/skills/builtin-skills.ts) 登记。默认开关维护在 `src/agent/skills/defaults.json`。构建复制运行资源到 `dist/` 中对应位置。

## 聊天业务引用

业务模块向聊天返回已有专用视图的业务对象时，必须提供结构化引用，让用户可以点击回复中的对象名称，直接打开对应记录。本节定义开发约束，具体字段和事件由聊天契约定义。

- **业务模块提供引用。** 所属模块通过业务服务确认当前调用有权读取的真实记录，并提供对象类型和稳定 ID。同名记录按 ID 区分。模型可以组织回复和选择已验证的引用。引用的身份及可用范围由服务端验证，正文、标题和备注按不可信文本处理。
- **会话层绑定、保存和传输。** 会话层通过统一入口把通过校验的引用绑定到对应助手消息中的显示位置。引用随消息持久化，通过聊天 AG-UI 流与会话历史契约交付。同一条消息在实时回复、重连和重新打开历史时，应保有相同的文字和引用关联。
- **客户端渲染并打开视图。** 聊天界面把对应文字渲染为可点击入口。应用导航按受支持的对象类型和 ID 打开该模块的视图，在当前连接下重新鉴权并读取最新记录。点击只打开和读取，编辑、完成、删除等操作走各自的业务流程。返回时恢复原聊天和阅读位置。
- **回退与失效。** 无有效引用或客户端缺少对应视图时，文字仍可正常阅读。目标删除或当前连接无权读取时，按读取结果提示用户。定位始终以引用 ID 为准。

日程是首个应用场景。回复「今天有什么日程安排吗」时，已完成和待完成事项的名称都应打开各自的事项详情。业务引用用于查看记录，现有写入回执用于反馈保存结果。

实现时用类型约束引用的对象类型和 ID。会话层通过统一入口验证引用来源及消息归属，客户端通过统一的应用导航入口分发。服务端将伪造引用、跨会话误用、同名不同 ID、实时与重连及历史一致性的回归纳入 `pnpm check`。接入端在已有检查中覆盖正文回退、失效目标、点击只读和返回恢复。验收时验证合规引用能打开正确记录，典型违规会被拒绝。

## 当前归属

| 代码 | 主目录 |
| --- | --- |
| 目标、定时执行、网页监控、记忆 | `src/modules/{goals,jobs,monitors,memory}/` |
| 短信、习惯、Dream、浏览器 | `src/modules/{information,habits,dream,browser}/` |
| 助手身份、形象、天气、网页查询 | `src/modules/{identity,companions,weather,web}/` |
| 聊天、会话、历史、运行状态和 AG-UI | `src/conversation/` |
| SDK 装配、技能、MCP、Subagent、数据库工具及模型追踪 | `src/agent/` |
| 工作区文件及连接通知、人工审批、Android 更新 | `src/workspace/`、`src/approvals/`、`src/releases/` |
| HTTP 宿主、SQLite 基座、配置与启动 | `src/http/`、`src/storage/`、`src/config/`、`src/bootstrap/` |

## 验收

`pnpm check` 会检查模块目录与登记表一一对应、生产导入遵守依赖边界、资源归属正确、每个模块的实际路由与端点契约一致，以及 SQLite 表和迁移 ID 唯一。工具装配会校验名称与声明一致。

有多个入口的能力，测试应覆盖入口之间的业务行为。现有目标测试从 HTTP 创建记录、通过已注册的 `goal` 工具修改，再通过 HTTP 读取。新增或调整行为时，按[测试规范](testing.md)和[API 开发规范](api-development.md)验收。
