import {
  notificationInput, type NotificationDeliveryStatus, type NotificationInput,
  type NotificationPage, type NotificationRecord, type PublishNotificationsWith,
} from "../../shared/notification-contract.js";

export type NotificationChannel = keyof NotificationRecord["delivery"];
export type InsertNotification = (
  input: NotificationInput, delivery: NotificationRecord["delivery"], now: number,
) => { record: NotificationRecord; changed: boolean };
export type NotificationRepository = {
  write<T>(work: (insert: InsertNotification) => T): Promise<T>;
  get(id: string): NotificationRecord | undefined;
  list(after: number, limit: number): NotificationPage;
  markRead(id: string, timestamp: string): Promise<{ record: NotificationRecord | undefined; changed: boolean }>;
  nextDue(channel: NotificationChannel, now: number): NotificationRecord | undefined;
  settle(id: string, channel: NotificationChannel, status: Exclude<NotificationDeliveryStatus, "pending">): Promise<boolean>;
  retry(id: string, channel: NotificationChannel, now: number): Promise<void>;
};

type AgendaNotification = Extract<NotificationRecord, { kind: "agenda_reminder" }>;
type DeliveryOutcome = "delivered" | "skipped";
// 系统推送默认只传通知身份和策略，设备通过已鉴权的 API 读取正文和跳转目标。
export type SystemNotificationDelivery = (
  notification: Pick<NotificationRecord, "id" | "kind" | "strategy">, signal: AbortSignal,
) => Promise<DeliveryOutcome>;

export const createNotificationService = (repository: NotificationRepository, options: {
  conversation: (record: AgendaNotification, signal: AbortSignal) => Promise<DeliveryOutcome>;
  system?: SystemNotificationDelivery;
  onChanged: (id: string) => void;
  now?: () => number;
  pollIntervalMs?: number;
}) => {
  const now = options.now ?? Date.now;
  const stop = new AbortController();
  const active = new Map<NotificationChannel, Promise<void>>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closing: Promise<void> | undefined;
  const changed = (id: string) => {
    try { options.onChanged(id); } catch { /* 在线信号失败时，客户端仍可补读已持久化的通知。 */ }
  };

  const drain = async (channel: NotificationChannel) => {
    for (let count = 0; count < 20 && !stop.signal.aborted; count++) {
      const record = repository.nextDue(channel, now());
      if (!record) break;
      let outcome: DeliveryOutcome | "unavailable";
      try {
        if (channel === "conversation") {
          outcome = record.kind === "agenda_reminder" ? await options.conversation(record, stop.signal) : "skipped";
        } else {
          const { id, kind, strategy } = record;
          const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)]);
          outcome = options.system ? await options.system({ id, kind, strategy }, signal) : "unavailable";
        }
      } catch {
        // 各渠道独立重试。关闭中断不推进重试时间，重启可以立即继续。
        if (!stop.signal.aborted) await repository.retry(record.id, channel, now());
        continue;
      }
      if (await repository.settle(record.id, channel, outcome)) changed(record.id);
    }
  };
  const kick = () => {
    if (!timer || stop.signal.aborted) return;
    for (const channel of ["conversation", "system"] as const) {
      if (active.has(channel)) continue;
      const pending = drain(channel)
        .catch(() => console.warn("[pi-muse] Notification delivery could not be recorded"))
        .finally(() => { active.delete(channel); });
      active.set(channel, pending);
    }
  };

  const publishWith: PublishNotificationsWith = async (work) => {
    const insertedIds: string[] = [];
    const result = await repository.write((insert) => {
      stop.signal.throwIfAborted();
      return work((value) => {
        const input = notificationInput.parse(value);
        const { record, changed: inserted } = insert(input, {
          conversation: input.kind === "agenda_reminder" ? "pending" : input.kind === "chat_finished" ? "delivered" : "skipped",
          system: input.strategy === "conversation_only" ? "skipped" : options.system ? "pending" : "unavailable",
        }, now());
        if (inserted) insertedIds.push(record.id);
        return record;
      });
    });
    for (const id of insertedIds) changed(id);
    kick();
    return result;
  };

  return {
    publish: (value: NotificationInput): Promise<NotificationRecord> => publishWith((publish) => publish(value)),
    publishWith,
    get: repository.get,
    list: repository.list,
    markRead: async (id: string) => {
      const { record, changed: updated } = await repository.markRead(id, new Date(now()).toISOString());
      if (updated) changed(id);
      return record;
    },
    start: () => {
      if (timer || stop.signal.aborted) return;
      timer = setInterval(kick, options.pollIntervalMs ?? 1_000);
      timer.unref();
      kick();
    },
    close: () => {
      if (closing) return closing;
      stop.abort();
      clearInterval(timer);
      return closing = Promise.all([...active.values()]).then(() => undefined);
    },
  };
};

export type NotificationService = ReturnType<typeof createNotificationService>;
