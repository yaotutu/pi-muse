# 用户通知开发规范

用户通知是服务端的公共能力。业务模块保存提醒和执行结果，通知服务记下发生了什么、用户应去哪里查看，以及各渠道的投递结果。[`src/notifications/`](../src/notifications/) 管理持久记录及投递，`/api/events` 复用工作区已有连接发布变更信号。

业务模块负责决定何时通知、提供业务内容和可读取的目标。渠道策略、投递记录、失败重试与客户端呈现走公共通知能力。新增业务提醒时复用 `notifications.publish` 或 `notifications.publishWith`，定时执行的输出选择遵循[定时任务开发规范](scheduled-task-development.md)。

## 类型和默认策略

| 类型 | 业务事实与跳转目标 | 策略 |
| --- | --- | --- |
| `chat_finished` | 已保存的聊天结果，包含 `sessionId`、`piSessionId` 和 `runId` | `when_away` |
| `job_finished` | 已保存的独立执行，按所属会话和运行 ID 读取结果 | 执行任务主动请求时发布 `when_away` |
| `agenda_reminder` | 已确认触发的提醒，指向对应事项 | `reminder`，向主会话投递提醒并请求系统通知 |

通知类型、策略与目标由[共享契约](../src/shared/notification-contract.ts)共同校验。新增类型时同步通知存储、投递策略、HTTP 契约和接入端的目标处理，按业务发生身份验证重复发布。

`conversation_only` 只让用户在会话看到执行结果。`when_away` 让 App 根据页面与前后台状态决定是否弹出提示。当前结果页直接呈现结果，其他前台页面用可点击的站内提示，后台或退出时由系统通知渠道接力。`reminder` 始终提供主动提醒。同一台设备用通知 `id` 对齐站内提示和系统通知，避免重复打扰。通知上的 `readAt` 与渠道投递状态分开维护。

## 服务端接入步骤

1. 从所属模块取得已经保存的业务事实。为每次发生提供稳定的 `sourceId`，同一执行的重试沿用该值，周期性任务的下一轮需要新值。会话运行目标使用实际结果所在的 `piSessionId`，防止跳到重置后的历史。
2. 通过 `notifications.publish` 提交类型、策略、时间、简短文本和结构化目标。`(kind, sourceId)` 相同的重试取回同一条通知。来源相同但内容不同会报错。业务与通知共用主库时，可在 `notifications.publishWith` 的同步回调中写入业务事实，并用回调提供的 `publish` 登记通知。回调抛错则整笔回滚，变更信号和投递在提交后启动。通过其他存储保存业务时，按持久记录补扫并用稳定来源键去重。
3. 通知记录和投递状态同时写入 SQLite。会话投递沿用通知 `id` 作为会话消息身份。聊天及定时任务的通知以已经保存的执行记录为目标。定时执行的会话输出由任务单独选择，通知渠道的 `delivery.conversation` 为 `skipped`。待投递的记录可以重启续投，渠道失败采用退避重试。系统渠道可能遇到受理后未能记录回执的情况，重试身份仍是同一个 `id`。
4. Android 或其他系统渠道通过 `SystemNotificationDelivery` 在启动层接入。适配器使用 `AbortSignal` 处理超时和关停，沿用通知 ID 去重，返回 `delivered` 表示网关已受理，`skipped` 表示策略决定无需投递。默认启动尚未配置系统渠道，记录中显示 `unavailable`。适配入口只传 ID、类型和策略，设备通过当前连接鉴权读取详情。

日程扫描使用 `publishWith`，把待触发提醒的状态与通知写入同一个事务。每次确认触发都生成独立的来源键，替换后再次触发会登记新通知。已经触发的历史提醒不会补发。日程提供事项标题、触发时间和事项目标。主会话投递由通知服务负责，手机推送与前台提示随各端接入落地。独立定时执行可用 `report_scheduled_result` 单独选择会话消息和主动通知。静默任务只登记执行结果。普通聊天的生产流程仍待接入。

## 客户端接入

每个服务连接沿用一条 `/api/events`。收到 `notification_updated` 或重连收到 `ready` 后，调用 `GET /api/notifications?after=<cursor>&limit=<n>`。首次连接从 `after=0` 开始。保存上次成功处理的游标，`hasMore` 为真时继续翻页。按通知 `id` 去重，并用更大的 `revision` 覆盖旧记录。历史补同步、已读变更和渠道状态变更可以刷新记录，弹出提示时仍按同一设备的通知 ID 去重。

系统推送或应用内入口可以通过 `GET /api/notifications/:id` 读取目标。用户打开通知后调用 `POST /api/notifications/:id/read`，重复调用保留第一次的已读时间。点击会话运行时核对当前 `piSessionId` 并读取对应的运行，点击日程目标时按 `itemId` 读取事项。目标删除或会话重置时提示不可用。

## 验收

通过现有 `pnpm check` 及[通知投递测试](../tests/unit/user-notification-delivery.test.ts)验证候选入参的类型和运行时边界、持久去重、重启续投、渠道独立失败及 SSE 与 HTTP 补读。接入实际业务时再从真实触发者走到会话消息、站内提示或系统通知，检查点击目标、前后台接力、权限关闭和重复投递。
