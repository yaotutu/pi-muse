import { Hono } from "hono";
import type { HttpDependencies } from "../../../bootstrap/types.js";
import { presentJob } from "./job-presenters.js";
import type { SchedulesDto } from "./schemas.js";

const systemSchedules = [
  { id: "dream", title: "记忆整理", description: "定期整理待处理的对话记忆。" },
  { id: "habits", title: "习惯归纳", description: "定期检查并归纳到期的习惯资料。" },
  { id: "sms", title: "短信后台处理", description: "定期检查待处理的短信队列。" },
] as const;

// 聚合只读取各所有者的数据。任务操作路由只接收用户任务的存储 ID。
export const createSchedulesRoutes = ({ jobs, agenda, subagents, dream, habits, information }: Pick<HttpDependencies, "jobs" | "agenda" | "subagents" | "dream" | "habits" | "information">) => {
  const app = new Hono();
  app.get("/api/schedules", async (c) => {
    const [userJobs, items, dreamState, habitDomains, smsRuns, enabled] = await Promise.all([
      jobs.list(), agenda.list({ status: "all" }), dream.describeAll(),
      habits.listSubagentSummaries(), information.listRuns({ kind: "realtime", limit: 1 }),
      Promise.all(systemSchedules.map(({ id }) => subagents.isEnabled(id))),
    ]);
    const latestHabit = habitDomains.flatMap(({ lastRunAt, lastRunStatus }) =>
      lastRunAt && lastRunStatus ? [{ at: lastRunAt, status: lastRunStatus }] : [],
    ).sort((a, b) => b.at.localeCompare(a.at))[0];
    const latestSms = smsRuns.runs[0];
    const lastRuns = {
      dream: dreamState.lastRun && { at: dreamState.lastRun.at, status: dreamState.lastRun.status },
      habits: latestHabit,
      sms: latestSms && { at: latestSms.startedAt, status: latestSms.status },
    };
    const system = systemSchedules.map((schedule, index) => ({
      ...schedule, id: `system:${schedule.id}` as const, source: "system" as const, access: "read_only" as const,
      enabled: enabled[index]! && (schedule.id !== "dream" || dreamState.enabled),
      lastRun: lastRuns[schedule.id],
    }));
    const reminders: Extract<SchedulesDto["managed"][number], { source: "agenda" }>[] = items.flatMap((item) => item.reminders.map((reminder) => ({
      source: "agenda", access: "open_source", id: `agenda:${reminder.id}`, itemId: item.id, reminderId: reminder.id,
      title: item.title, fireAt: reminder.fireAt, triggeredAt: reminder.triggeredAt,
      status: reminder.status, reminderKind: reminder.kind,
      ...(reminder.offsetMinutes !== undefined ? { offsetMinutes: reminder.offsetMinutes } : {}),
    })));
    reminders.sort((a, b) => a.fireAt.localeCompare(b.fireAt));
    const result: SchedulesDto = { jobs: userJobs.map((job) => presentJob(job, jobs.latestForJob(job.id))), managed: [...reminders, ...system] };
    return c.json(result);
  });
  return app;
};
