import type { ScheduledJobOutcome } from "../../../shared/scheduled-execution.js";
import type { Job } from "../domain/types.js";
import type { JobDto, JobDetailDto, RunEventDto } from "./schemas.js";

const latestDate = (...values: (string | undefined)[]) =>
  values.filter((value): value is string => !!value && Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];

const presentJobStatus = (job: Job, run?: ScheduledJobOutcome): JobDto["status"] => {
  if (job.controlState === "paused") return "paused";
  if (job.controlState === "cancelled") return "cancelled";
  if (job.controlState === "retry_pending") return "queued";
  if (run && (!job.enabled || run.status !== "succeeded")) return run.status;
  if (job.enabled) return !run && job.lastStatus === "failed" ? "failed" : "scheduled";
  if (!job.daily && job.lastStatus)
    return job.lastStatus === "completed" ? "succeeded" : "failed";
  return "cancelled";
};

/** 定时任务 DTO：只投影 jobs 已记录的事实，不拥有执行或持久化状态。 */
export const presentJob = (job: Job, run?: ScheduledJobOutcome): JobDto => ({
  id: job.id,
  title: job.prompt.slice(0, 80),
  prompt: job.prompt,
  kind: "job" as const,
  source: "user",
  access: "editable",
  daily: job.daily,
  at: job.at,
  enabled: job.enabled,
  status: presentJobStatus(job, run),
  createdAt: job.createdAt,
  updatedAt: latestDate(job.createdAt, job.updatedAt, run?.endedAt ?? run?.startedAt ?? job.lastRunAt, job.lastControl?.at) ?? job.createdAt,
  nextRunAt: job.enabled ? job.nextRunAt : undefined,
  lastRunAt: run?.startedAt ?? job.lastRunAt,
  ...(run ? { lastRunId: run.runId, lastRunStatus: run.status } : {}),
  lastResult: run ? run.result ?? undefined : job.lastResult,
  error: (run ? run.status === "failed" : job.lastStatus === "failed") ? "Last run failed" : null,
  originSessionId: job.originSessionId ?? "main",
});

/**
 * 当前 JSON 只保存最近一次运行，不伪造多次执行步骤。
 * 每个事件 ID 由 job + 事实类型 + 时间组成，重启/刷新保持稳定。
 */
export const presentJobDetail = (job: Job, run?: ScheduledJobOutcome): JobDetailDto => {
  const controlTitles: Record<Job["lastControl"] extends { action: infer A } | undefined ? A & string : never, string> = { pause: "Task paused", resume: "Task resumed", cancel: "Task cancelled", retry: "Retry requested" };
  const events: RunEventDto[] = [
    {
      id: `${job.id}:created`, taskId: job.id, date: job.createdAt,
      kind: "status" as const, title: "Task created", detail: "Scheduled task created.",
    },
    ...(job.lastControl ? [{
      id: `${job.id}:control:${job.lastControl.at}`, taskId: job.id,
      date: job.lastControl.at, kind: "status" as const,
      title: controlTitles[job.lastControl.action], detail: `Latest control: ${job.lastControl.action}. Pause/cancel affect future scheduling only.`,
    }] : []),
    ...(run ? [{
      id: run.runId, taskId: job.id, date: run.endedAt ?? run.startedAt,
      kind: run.status === "failed" ? "error" as const : run.status === "succeeded" ? "result" as const : "status" as const,
      title: run.status, detail: run.result ?? "",
    }] : job.lastRunAt ? [{
      id: `${job.id}:run:${job.lastRunAt}`, taskId: job.id, date: job.lastRunAt,
      kind: job.lastStatus === "completed" ? "result" as const : job.lastStatus === "failed" ? "error" as const : "observation" as const,
      title: job.lastStatus === "completed" ? "Latest run succeeded" : job.lastStatus === "failed" ? "Latest run failed" : "Latest recorded run",
      detail: job.lastResult ?? "No execution result was recorded.",
    }] : []),
  ].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  return { job: presentJob(job, run), events };
};
