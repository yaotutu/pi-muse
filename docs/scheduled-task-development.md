# 定时任务开发规范

涉及到期触发、后台执行或排期管理时，先确定业务状态的归属、每次触发的身份、执行结果的存放位置，以及谁有管理权限。需要用户通知时同时遵循[用户通知开发规范](notification-development.md)。

## 到期交付与独立执行

- 用户创建的定时任务统一走 [jobs 服务](../src/modules/jobs/domain/job-service.ts)。Agent 工具与 HTTP 使用同一业务规则。每天重复使用服务端本地时间 `HH:mm`，一次性排期使用带明确时区的 ISO 时间。统一复用[排期校验](../src/modules/jobs/domain/schedule-calculator.ts)。
- 调度器只扫描和交付到期任务。推进下次排期或结束一次性排期，与写入待执行记录共用同一个 SQLite 事务。复用 `dispatchDue` 和现有执行 repository 的受理入口，避免排期已推进但执行未登记。每次受理保存任务内容快照，后续编辑作用于未来排期。
- [独立执行服务](../src/executions/domain/scheduled-runs.ts)持有 `runId`、结果和停止控制。执行使用独立内存会话，可与同一会话的聊天及其他后台执行并行，继续遵守执行池的并发上限。重启后继续处理已有排队记录，先前正在运行的记录标记失败。停止一次执行按所属会话与 `runId` 操作，暂停和取消排期通过任务接口控制后续触发。
- `sessionId` 标识所属会话，`piSessionId` 标识执行开始时绑定的会话历史。读取执行详情和交付输出时保留绑定校验，避免将结果投递到重置后的历史。

## 输出由每次执行决定

普通最终回复保存在执行记录。任务按自己的指令用 `report_scheduled_result` 选择写入所属会话、发布用户通知、两者都做或保持静默。只有成功的执行才交付所选输出。通知指向已保存的执行记录，即使任务未写入会话也能查看。调度器的接口保持为[到期交付数据](../src/shared/scheduled-execution.ts)，通知通过统一通知服务发布。

## 排期来源和权限

工作区排期页读取 `GET /api/schedules`，会话内任务列表读取 `GET /api/jobs?sessionId=<sessionId>`。[排期汇总](../src/modules/jobs/http/schedules.ts)直接读取权威业务状态。来源描述管理归属，所属会话由会话 ID 表达。

| 来源 | 权限 | 接入要求 |
| --- | --- | --- |
| `user` | `editable` | 用户任务由 jobs 服务维护，使用现有任务变更接口。 |
| `agenda` | `open_source` | 提醒由日程模块维护，通过原事项和提醒 ID 管理。到期后由日程模块提交触发事实，并通过统一通知服务发布。 |
| `system` | `read_only` | 系统调度器及其所属模块持有设置和运行事实。汇总页展示可用的启用状态和最近执行。条件扫描仅在有明确下次执行事实时展示该时间。 |

变更权限由服务端资源归属保证。任务的修改、控制和删除接口只在用户任务 repository 查找目标。客户端按 `access` 提供入口，收到 `schedules_updated` 或重连后回读当前视图。字段与接口以[契约](../src/modules/jobs/http/endpoints.ts)和 `/openapi.json` 为准。

## 验收

涉及调度和权限的改动把回归接入 `pnpm check`。复用[定时执行集成测试](../tests/integration/scheduled-runs.test.ts)，验证同会话并行、执行结果和输出选择、停止单次运行、来源和跨来源写入拒绝。变更事务或恢复时，覆盖同一到期记录重复扫描、交付失败及重启后的持久状态。涉及新的业务接入时，验证真实入口到执行结果的完整路径，通知按[通知验收](notification-development.md#验收)核对。
