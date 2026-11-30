import type { ConversationExecution } from "../../conversation/domain/ports.js";
import type { SessionStatus, StatusRun } from "../../conversation/domain/session-status.js";
import type { ScheduledOutput, ScheduledRun, ScheduledRunRepository } from "./scheduled-types.js";

const CONCURRENT_RUNS = 4;
const CONCURRENT_WRITES = 4;
const POLL_MS = 1_000;

type Work = { sessionId: string; controller: AbortController; done: Promise<void> };
type Options = {
  // 只在持有会话生命周期短锁时绑定历史；模型和工具在锁外运行。
  bind: (run: ScheduledRun, start: (piSessionId: string) => Promise<boolean>) => Promise<boolean>;
  begin: (run: ScheduledRun) => StatusRun;
  capacity: () => number;
  open: (run: ScheduledRun, status: StatusRun, selectOutput: (output: ScheduledOutput) => void) => Promise<ConversationExecution>;
  deliver: (run: ScheduledRun, channel: keyof ScheduledOutput, signal: AbortSignal) => Promise<void>;
  cancelApprovals: (sessionId: string, runId: string) => Promise<void>;
  onChanged: () => void;
};

const storedStatus = (run: ScheduledRun): SessionStatus | undefined => {
  if (run.snapshot) return run.snapshot;
  if (run.status === "queued" || run.status === "running" || !run.endedAt) return undefined;
  return {
    sessionId: run.sessionId, runId: run.runId, jobId: run.jobId, source: "job", revision: 1,
    title: run.prompt.slice(0, 500), status: run.status, phase: null,
    label: run.status === "failed" ? "执行中断，可在定时任务中重试" : "执行已停止",
    tools: [], subagents: [], pendingApprovalIds: [], steps: [],
    startedAt: run.startedAt, updatedAt: run.endedAt, endedAt: run.endedAt,
  };
};

export const createScheduledRuns = (repository: ScheduledRunRepository, options: Options) => {
  const running = new Map<string, Work>();
  const outputs = { message: new Map<string, Work>(), notification: new Map<string, Work>() };
  const live = new Map<string, StatusRun>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;

  const execute = async (queued: ScheduledRun, stop: AbortSignal) => {
    if (!await options.bind(queued, (id) => repository.start(queued.runId, id, new Date().toISOString()))) {
      if (await repository.cancelQueued(queued.runId)) options.onChanged();
      return;
    }
    const run = repository.get(queued.runId)!;
    options.onChanged();
    let status: StatusRun | undefined;
    let outcome: "succeeded" | "failed" | "cancelled" = "failed";
    let result: string | null = null;
    let output: ScheduledOutput = {};
    try {
      stop.throwIfAborted();
      status = options.begin(run);
      live.set(run.runId, status);
      const execution = await options.open(run, status, (value) => { output = value; });
      const abort = () => {
        void options.cancelApprovals(run.sessionId, run.runId).catch(() => undefined);
        void execution.abort().catch(() => undefined);
      };
      let stopReason: string | undefined;
      const unsubscribe = execution.subscribe((event) => {
        if (event.type === "assistant_end") {
          stopReason = event.reason;
          result = event.text.trim().slice(0, 12_000) || null;
        }
      });
      stop.addEventListener("abort", abort, { once: true });
      try {
        stop.throwIfAborted();
        await execution.prompt(run.prompt);
        await execution.waitForIdle();
        stop.throwIfAborted();
        if (stopReason === "stop") outcome = "succeeded";
      } finally {
        stop.removeEventListener("abort", abort);
        unsubscribe();
        await execution.dispose();
      }
    } catch {
      outcome = stop.aborted ? "cancelled" : "failed";
    }
    const label = stop.aborted ? "执行已停止" : undefined;
    const completedAt = new Date().toISOString();
    const snapshot = status?.finish(outcome, label) ?? storedStatus({ ...run, status: outcome, endedAt: completedAt })!;
    for (;;) {
      try {
        const finished = await repository.finish(run.runId, snapshot, outcome === "succeeded" ? result : null, outcome === "succeeded" ? output : {});
        if (finished) options.onChanged();
        break;
      } catch (error) {
        if (closed) throw error;
        // 已经执行过的任务只补存终态，不重放模型或工具。
        await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
      }
    }
  };

  const track = (collection: Map<string, Work>, run: ScheduledRun, work: (signal: AbortSignal) => Promise<void>) => {
    const controller = new AbortController();
    const done = Promise.resolve().then(() => work(controller.signal))
      .catch(() => console.warn("[pi-muse] Scheduled execution state could not be processed"))
      .finally(() => { collection.delete(run.runId); });
    collection.set(run.runId, { sessionId: run.sessionId, controller, done });
  };
  const kick = () => {
    if (!timer || closed) return;
    const opening = running.size - live.size;
    const slots = Math.min(CONCURRENT_RUNS - running.size, options.capacity() - opening);
    if (slots > 0) {
      const waiting = repository.queued(slots + running.size).filter((run) => !running.has(run.runId));
      for (const run of waiting.slice(0, slots)) track(running, run, async (signal) => {
        try { await execute(run, signal); } finally { live.delete(run.runId); }
      });
    }
    for (const channel of ["message", "notification"] as const) {
      const active = outputs[channel];
      const available = CONCURRENT_WRITES - active.size;
      if (available <= 0) continue;
      for (const run of repository.pendingOutput(channel, available, new Set(active.keys()))) {
        track(active, run, async (signal) => {
          await options.deliver(run, channel, signal);
          await repository.settleOutput(run.runId, channel);
        });
      }
    }
  };
  const poll = () => {
    try { kick(); } catch { console.warn("[pi-muse] Scheduled executions could not be read"); }
  };
  const getStatus = (run: ScheduledRun) => live.get(run.runId)?.snapshot() ?? storedStatus(run);

  return {
    kick: poll,
    start: async () => {
      if (timer || closed) return;
      await repository.recover(new Date().toISOString());
      if (closed) return;
      timer = setInterval(poll, POLL_MS);
      timer.unref();
      poll();
    },
    latestForJob: repository.latestForJob,
    isRunningFor: repository.hasInFlight,
    list: (sessionId: string, piSessionId: string) => repository.list(sessionId, piSessionId).flatMap((run) => {
      const status = getStatus(run);
      return status ? [status] : [];
    }),
    get: (sessionId: string, piSessionId: string, runId: string) => {
      const run = repository.get(runId);
      if (!run || run.sessionId !== sessionId || run.piSessionId !== piSessionId) return undefined;
      const status = getStatus(run);
      return status && { status, result: run.result };
    },
    stop: async (sessionId: string, runId: string) => {
      const run = repository.get(runId);
      if (!run || run.sessionId !== sessionId) return false;
      if (run.status === "queued" && await repository.cancelQueued(runId)) {
        options.onChanged();
        return true;
      }
      const current = running.get(runId);
      if (!current || repository.get(runId)?.status !== "running") return false;
      current.controller.abort();
      return true;
    },
    discardSession: async (sessionId: string) => {
      await repository.discardSession(sessionId);
      for (const group of [running, outputs.message, outputs.notification]) {
        for (const work of group.values()) if (work.sessionId === sessionId) work.controller.abort();
      }
    },
    close: () => {
      if (closing) return closing;
      closed = true;
      clearInterval(timer);
      const pending = [...running.values(), ...outputs.message.values(), ...outputs.notification.values()];
      for (const work of pending) work.controller.abort();
      return closing = Promise.all(pending.map(({ done }) => done)).then(() => undefined);
    },
  };
};

export type ScheduledRuns = ReturnType<typeof createScheduledRuns>;
