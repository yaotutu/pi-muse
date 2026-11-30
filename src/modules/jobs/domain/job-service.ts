import { randomUUID } from "node:crypto";
import type { ScheduledDispatch, ScheduledJobOutcome } from "../../../shared/scheduled-execution.js";
import type { JobRepository } from "./ports.js";
import { assertValidSchedule, nextRunAfter } from "./schedule-calculator.js";
import type { Job, JobControlAction, JobControlResult } from "./types.js";

/**
 * 所有控制共用完整的读改写队列，按对象身份仅替换旧文件中首次命中的任务。
 * 在同一写入队列读取最新执行状态，避免对已有排队或运行记录的任务重复提交重试。
 */
const controlJob = (
  repository: JobRepository,
  id: string,
  action: JobControlAction,
  latestForJob: (id: string) => ScheduledJobOutcome | undefined,
): Promise<JobControlResult> => repository.update<JobControlResult>((items) => {
  const job = items.find((item) => item.id === id);
  if (!job) return { result: { ok: false, code: "not_found", message: "Task not found" } };
  const conflict = (message: string) => ({ result: { ok: false as const, code: "conflict" as const, message } });
  const unchanged = () => ({ result: { ok: true as const, job } });
  const latest = latestForJob(id);
  const now = new Date();
  const at = now.toISOString();
  let updated: Job;
  if (action === "pause") {
    if (job.controlState === "paused" && !job.enabled) return unchanged();
    if (!job.enabled || job.controlState === "cancelled")
      return conflict("Only an active task can be paused");
    updated = { ...job, enabled: false, controlState: "paused", lastControl: { action, at } };
  } else if (action === "resume") {
    if (job.controlState !== "paused") return conflict("Only a paused task can be resumed");
    if (!job.daily && (!Number.isFinite(Date.parse(job.at)) || Date.parse(job.at) <= now.getTime()))
      return conflict("This one-time task has expired. Create a new reminder instead of resuming it");
    updated = {
      ...job, enabled: true, controlState: undefined,
      nextRunAt: nextRunAfter(job.daily, job.at, now), lastControl: { action, at },
    };
  } else if (action === "cancel") {
    if (job.controlState === "cancelled") return unchanged();
    if (!job.daily && (latest ? latest.status === "succeeded" : job.lastStatus === "completed"))
      return conflict("A completed one-time task cannot be cancelled");
    updated = { ...job, enabled: false, controlState: "cancelled", lastControl: { action, at } };
  } else {
    if ((latest ? latest.status !== "failed" && latest.status !== "cancelled" : job.lastStatus !== "failed") || job.controlState)
      return conflict("Only a failed task without a pending retry can be retried");
    // 显式重试在下一次扫描时与新的执行记录一同提交。
    updated = {
      ...job, enabled: true, controlState: "retry_pending",
      nextRunAt: at, lastControl: { action, at },
    };
  }
  return {
    items: items.map((item) => item === job ? updated : item),
    result: { ok: true, job: updated },
  };
});

/** 排期只依赖存储和执行交接端口。 */
export const createJobService = (
  repository: JobRepository,
  latestForJob: (id: string) => ScheduledJobOutcome | undefined = () => undefined,
) => ({
  latestForJob,
  dispatchDue: async (
    now: Date,
    accept: (dispatch: ScheduledDispatch) => void,
    isBlocked: (sessionId: string, jobId: string) => boolean,
  ): Promise<number> => {
    const dispatched = await repository.update<ScheduledDispatch[]>((items) => {
      const result: ScheduledDispatch[] = [];
      const updated = items.map((job) => {
        const sessionId = job.originSessionId ?? "main";
        if (!job.enabled || Date.parse(job.nextRunAt) > now.getTime() || isBlocked(sessionId, job.id)) return job;
        result.push({ jobId: job.id, sessionId, scheduledAt: job.nextRunAt, prompt: job.prompt });
        return {
          ...job,
          controlState: undefined,
          enabled: job.daily,
          nextRunAt: job.daily ? nextRunAfter(true, job.at, now) : job.nextRunAt,
        };
      });
      return result.length ? { items: updated, result } : { result };
    }, (items) => { for (const item of items) accept(item); });
    return dispatched.length;
  },
  list: (): Promise<Job[]> => repository.read(),
  get: async (id: string): Promise<Job | undefined> =>
    (await repository.read()).find((job) => job.id === id),
  control: (id: string, action: JobControlAction) => controlJob(repository, id, action, latestForJob),

  /**
   * 启动时对存量全部任务（无论 enabled 或停用）先做严格排期校验，遇到非法时刻立即拒绝启动，
   * 确保坏记录文件字节原样保留，不静默过滤、不自动禁用、不改写坏条目；
   * 校验通过后再重算 daily 与停用过期 once。没有断点续跑。
   */
  reconcileOnStart: (): Promise<void> => repository.update((items) => {
    // 先严格校验所有存量任务（包含 enabled 与停用），坏条目直接抛错阻止启动
    for (const job of items) {
      assertValidSchedule(job.daily, job.at);
    }
    const now = new Date();
    const updated = items.map((original) => {
      const job = original;
      if (job.controlState === "retry_pending") return job;
      if (!job.enabled) return job;
      if (!job.daily && Date.parse(job.at) <= now.getTime()) return { ...job, enabled: false };
      const nextRunAt = nextRunAfter(job.daily, job.at, now);
      return nextRunAt === job.nextRunAt ? job : { ...job, nextRunAt };
    });
    return {
      ...(updated.some((job, index) => job !== items[index]) ? { items: updated } : {}),
      result: undefined,
    };
  }),

  add: (prompt: string, daily: boolean, at: string, originSessionId: string = "main"): Promise<Job> => repository.update((items) => {
    const trimmedPrompt = prompt.trim();
    const trimmedAt = at.trim();
    assertValidSchedule(daily, trimmedAt);
    const job: Job = {
      id: randomUUID(), prompt: trimmedPrompt, daily, at: trimmedAt, enabled: true,
      createdAt: new Date().toISOString(), nextRunAt: nextRunAfter(daily, trimmedAt, new Date()),
      originSessionId,
    };
    return { items: [...items, job], result: job };
  }),

  /** 对话 schedule 与页面 Cancel 复用同一转换；已完成 once 保持原有幂等确认，不改结果。 */
  cancel: async (id: string): Promise<boolean> => {
    const result = await controlJob(repository, id, "cancel", latestForJob);
    if (result.ok) return true;
    return result.code === "conflict";
  },

  /** 级联删除属于指定会话的全部定时任务 */
  removeByOriginSessionId: (originSessionId: string): Promise<number> => repository.update((items) => {
    const remaining = items.filter((item) => (item.originSessionId ?? "main") !== originSessionId);
    const count = items.length - remaining.length;
    return { items: remaining, result: count };
  }),

  /** 转移时只改归属，原排期与运行记录仍由同一任务持有。 */
  moveByOriginSessionId: (from: string, to: string): Promise<void> => repository.update((items) => ({
    items: items.map((item) => (item.originSessionId ?? "main") === from ? { ...item, originSessionId: to } : item),
    result: undefined,
  })),

  /** 彻底删除单项定时任务；成功返回 true，不存在返回 false。 */
  remove: (id: string): Promise<boolean> => repository.update((items) => {
    const exists = items.some((item) => item.id === id);
    if (!exists) return { result: false };
    return { items: items.filter((item) => item.id !== id), result: true };
  }),

  /**
   * 修改定时任务的提示词或执行时刻（daily/at）。
   * 无论任务是否处于调度中（包含 paused/cancelled 任务），最终合并后的 schedule
   * 必须通过领域排期校验，在 repository 读改写事务内校验防并发绕过；
   * 若设定时刻改变且任务处于调度中（enabled），基于当前时间重算 nextRunAt。
   */
  update: (
    id: string,
    updates: { prompt?: string; daily?: boolean; at?: string },
  ): Promise<Job | undefined> => repository.update((items) => {
    const job = items.find((item) => item.id === id);
    if (!job) return { result: undefined };
    const prompt = updates.prompt !== undefined ? updates.prompt.trim() : job.prompt;
    const daily = updates.daily !== undefined ? updates.daily : job.daily;
    const at = updates.at !== undefined ? updates.at.trim() : job.at;

    // 校验合并后的排期设定；无论 enabled 与否都拒绝非法排期
    assertValidSchedule(daily, at);

    const timeChanged = daily !== job.daily || at !== job.at;
    const nextRunAt = timeChanged && job.enabled ? nextRunAfter(daily, at, new Date()) : job.nextRunAt;
    const updatedAt = new Date().toISOString();
    const updated: Job = {
      ...job,
      prompt,
      daily,
      at,
      nextRunAt,
      updatedAt,
    };
    return { items: items.map((item) => item === job ? updated : item), result: updated };
  }),

  /**
   * 只保存本次结果。补存传回实际完成时间，不重跑模型，也不覆盖期间的 pause/cancel。
   * retry_pending 在本次结果写入时消费；lastControl 保留作为最近控制事实。
   */
  markRun: (
    id: string,
    status: "completed" | "failed",
    result: string,
    completedAt: Date = new Date(),
    dispatched?: Pick<Job, "daily" | "at" | "nextRunAt">,
  ): Promise<Job | undefined> => repository.update((items) => {
    const job = items.find((item) => item.id === id);
    if (!job) return { result: undefined };
    // 上一轮保留结果。运行中重新排期时，下一次调度仍按用户新配置生效。
    const sameSchedule = !dispatched || (job.daily === dispatched.daily && job.at === dispatched.at && job.nextRunAt === dispatched.nextRunAt);
    const updated: Job = {
      ...job,
      lastRunAt: completedAt.toISOString(), lastStatus: status, lastResult: result.slice(0, 2000),
      ...(sameSchedule && job.controlState === "retry_pending" ? { controlState: undefined } : {}),
      ...(sameSchedule && (job.daily ? { nextRunAt: nextRunAfter(true, job.at, completedAt) } : { enabled: false })),
    };
    return { items: items.map((item) => item === job ? updated : item), result: updated };
  }),
});

export type JobService = ReturnType<typeof createJobService>;
