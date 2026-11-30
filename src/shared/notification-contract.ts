import { z } from "zod";
import { SESSION_ID_PATTERN } from "../conversation/domain/session-id.js";

const sessionId = z.string().regex(SESSION_ID_PATTERN);
const piSessionId = z.string().min(1).max(128);
const runTarget = z.strictObject({
  kind: z.literal("run"), sessionId, piSessionId,
  runId: z.string().min(1).max(200),
});
const agendaTarget = z.strictObject({ kind: z.literal("agenda_item"), itemId: z.uuid() });
const common = {
  // 来源键标识一次发生。定时任务的多轮执行、同一提醒的再次触发各用不同来源键。
  sourceId: z.string().min(1).max(512),
  occurredAt: z.iso.datetime(),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(1000).optional(),
};
const chatFinished = z.strictObject({
  ...common, kind: z.literal("chat_finished"), target: runTarget,
  strategy: z.literal("when_away"),
});
const jobFinished = z.strictObject({
  ...common, kind: z.literal("job_finished"), target: runTarget,
  strategy: z.enum(["conversation_only", "when_away"]),
});
const agendaReminder = z.strictObject({
  ...common, kind: z.literal("agenda_reminder"), target: agendaTarget,
  strategy: z.literal("reminder"),
});
export const notificationInput = z.discriminatedUnion("kind", [chatFinished, jobFinished, agendaReminder]);

const deliveryStatus = z.enum(["pending", "delivered", "skipped", "unavailable"]);
const recordFields = {
  id: z.uuid(),
  revision: z.int().positive().describe("通知记录最后变更的持久游标，按服务实例的数据目录递增。"),
  readAt: z.iso.datetime().nullable(),
  delivery: z.strictObject({
    conversation: deliveryStatus.describe("日程到点消息由通知服务投递；定时任务通知不代写会话消息，显示 skipped。"),
    system: deliveryStatus.describe("delivered 表示推送渠道已受理；unavailable 表示当前未接入该渠道。"),
  }),
};
export const notificationRecord = z.discriminatedUnion("kind", [
  chatFinished.extend(recordFields), jobFinished.extend(recordFields), agendaReminder.extend(recordFields),
]);
export const notificationPage = z.strictObject({
  notifications: z.array(notificationRecord), cursor: z.int().nonnegative(), hasMore: z.boolean(),
});
const unsignedDecimal = z.string().regex(/^(?:0|[1-9]\d*)$/);
export const notificationQuery = z.strictObject({
  after: unsignedDecimal.pipe(z.coerce.number<string>().int().nonnegative()).optional()
    .describe("仅返回 revision 大于该游标的记录，缺省 0。"),
  limit: unsignedDecimal.pipe(z.coerce.number<string>().int().min(1).max(100)).optional()
    .describe("本页最多返回的记录数，范围 1–100，缺省 50。"),
});

export type NotificationInput = z.infer<typeof notificationInput>;
export type NotificationRecord = z.infer<typeof notificationRecord>;
export type NotificationPage = z.infer<typeof notificationPage>;
export type NotificationDeliveryStatus = z.infer<typeof deliveryStatus>;

/** 在同一个 SQLite 事务里写入业务事实和通知。发布函数只在同步回调内有效。 */
export type PublishNotificationsWith = <T>(
  work: (publish: (input: NotificationInput) => NotificationRecord) => T,
) => Promise<T>;
