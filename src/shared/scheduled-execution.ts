/** 调度器只交付到期事实，由后台执行服务持有每次运行及其输出。 */
export type ScheduledDispatch = {
  jobId: string;
  sessionId: string;
  scheduledAt: string;
  prompt: string;
};

export type ScheduledJobOutcome = {
  runId: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  startedAt: string;
  endedAt: string | null;
  result: string | null;
};
