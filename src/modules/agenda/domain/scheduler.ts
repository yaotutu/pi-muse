import type { AgendaService } from "./service.js";

/** 默认扫描间隔：每分钟一次，足够细且不打扰主进程。 */
export const AGENDA_SWEEP_INTERVAL_MS = 60_000;

export type AgendaScheduler = {
  start: () => void;
  close: () => Promise<void>;
};

/**
 * 日程提醒调度器：按固定间隔扫描到点提醒并把触发事实落库。
 *
 * 启动时先补扫一次，避免服务重启期间到点的提醒被漏掉；
 * 之后按固定间隔扫描。只负责触发判定，不负责通知渠道；
 * 触发结果由业务服务返回给宿主。关闭时停止新的扫描，并等待在途扫描结束。
 */
export const createAgendaScheduler = (
  agenda: Pick<AgendaService, "sweepDue">,
  options?: number | { pollIntervalMs?: number },
): AgendaScheduler => {
  const pollIntervalMs = typeof options === "number"
    ? options
    : options?.pollIntervalMs ?? AGENDA_SWEEP_INTERVAL_MS;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;
  let runningTick: Promise<void> | undefined;

  const tick = () => {
    if (closed || runningTick) return;
    runningTick = agenda.sweepDue()
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        runningTick = undefined;
      });
  };

  return {
    start: () => {
      if (closed || timer) return;
      // 启动即补扫：服务重启期间到点的提醒不能等一个完整间隔。
      tick();
      timer = setInterval(tick, pollIntervalMs);
      timer.unref();
    },
    close: () => {
      if (closing) return closing;
      closed = true;
      if (timer) clearInterval(timer);
      timer = undefined;
      closing = (async () => {
        await runningTick;
      })();
      return closing;
    },
  };
};
