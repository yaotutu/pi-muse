import { useEffect, useState } from "react";
import {
  controlJob,
  deleteJob,
  listJobs,
  createMonitor,
  controlMonitor,
  deleteMonitor,
  listMonitors,
  type MonitorItemDto,
  type JobDto,
} from "../lib/api";

// retry_pending 定时任务仍投影 queued；不根据定时配置猜测模型当前正在执行。
const statusLabel: Record<string, { text: string; className: string }> = {
  scheduled: { text: "已排期", className: "bg-blue-50 text-blue-700" },
  running: { text: "执行中", className: "bg-amber-50 text-amber-700" },
  paused: { text: "已暂停", className: "bg-stone-100 text-stone-600" },
  succeeded: { text: "上次成功", className: "bg-green-50 text-green-700" },
  failed: { text: "上次失败", className: "bg-red-50 text-red-700" },
  cancelled: { text: "已取消", className: "bg-stone-100 text-stone-400" },
  queued: { text: "排队中", className: "bg-stone-100 text-stone-600" },
};

const formatTime = (iso?: string) => {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("zh-CN", { hour12: false });
};

/** 任务页：仅展示定时任务（job）及其控制；新定时提醒请在聊天里说“X 点提醒我 Y”。 */
export const JobsView = ({ refreshKey }: { refreshKey: number }) => {
  const [tasks, setTasks] = useState<JobDto[]>([]);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const reload = () => setReloadVersion((version) => version + 1);
  const [busy, setBusy] = useState("");
  const [monitors, setMonitors] = useState<MonitorItemDto[]>([]);
  const [watchUrl, setWatchUrl] = useState("");
  const [watchCond, setWatchCond] = useState<"change" | "contains">("change");
  const [watchValue, setWatchValue] = useState("");
  const submitMonitor = async () => {
    try {
      await createMonitor({
        url: watchUrl.trim(),
        condition: watchCond,
        value: watchCond === "contains" ? watchValue.trim() : undefined,
        intervalMinutes: 30,
      });
      setWatchUrl("");
      setWatchValue("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建失败");
    }
    reload();
  };
  const actMonitor = async (id: string, action: "pause" | "resume" | "stop") => {
    try {
      await controlMonitor(id, action);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    }
    reload();
  };
  const removeMonitor = async (id: string) => {
    try {
      await deleteMonitor(id);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    }
    reload();
  };

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([listJobs(undefined, signal), listMonitors(undefined, signal)]).then(([jobs, monitors]) => {
      if (signal.aborted) return;
      if (jobs.status === "fulfilled") setTasks(jobs.value);
      if (monitors.status === "fulfilled") setMonitors(monitors.value);
      const failures: string[] = [];
      if (jobs.status === "rejected") failures.push("无法读取定时任务");
      if (monitors.status === "rejected") failures.push("无法读取网页监控");
      setReadError(failures.join("，"));
    });
    return () => controller.abort();
  }, [refreshKey, reloadVersion]);

  const remove = async (id: string) => {
    setBusy(`${id}:delete`);
    try {
      await deleteJob(id);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败");
    } finally {
      reload();
      setBusy("");
    }
  };

  const act = async (
    id: string,
    action: "pause" | "resume" | "cancel" | "retry",
  ) => {
    setBusy(`${id}:${action}`);
    try {
      const result = await controlJob(id, action);
      setError(result.ok ? "" : result.error ?? "操作失败");
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      reload();
      setBusy("");
    }
  };

  const Button = ({
    id,
    action,
    label,
    danger,
  }: {
    id: string;
    action: "pause" | "resume" | "cancel" | "retry";
    label: string;
    danger?: boolean;
  }) => (
    <button
      disabled={busy.length > 0}
      onClick={() => void act(id, action)}
      className={`rounded-lg border px-2.5 py-1 text-xs disabled:opacity-40 ${
        danger
          ? "border-red-200 text-red-600 hover:bg-red-50"
          : "border-stone-300 text-stone-600 hover:bg-stone-50"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-2xl space-y-4">
        <p className="text-xs text-stone-400">
          在聊天里可以请助手安排定时执行的任务，例如“明天 9 点帮我整理科技新闻”。
        </p>
        {error && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>
        )}
        {readError && (
          <button type="button" onClick={reload} className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
            {readError}，点此重试
          </button>
        )}
        {tasks.length === 0 && !error && !readError && (
          <div className="rounded-2xl border border-dashed border-stone-300 py-12 text-center text-sm text-stone-400">
            还没有定时任务
          </div>
        )}
        {tasks.map((task) => {
          const badge =
            statusLabel[task.status] ?? {
              text: task.status,
              className: "bg-stone-100 text-stone-600",
            };
          const active = task.status === "scheduled" || task.status === "queued" || task.status === "running";
          return (
            <div key={task.id} className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-stone-800">{task.prompt}</p>
                  <p className="mt-1 text-xs text-stone-400">
                    下次 {formatTime(task.nextRunAt)} · 更新 {formatTime(task.updatedAt)}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                >
                  {badge.text}
                </span>
              </div>
              {task.lastResult && (
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">
                  {task.lastResult}
                </p>
              )}
              {task.error && (
                <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                  {task.error}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                {active && (
                  <Button id={task.id} action="pause" label="暂停" />
                )}
                {task.status === "paused" && (
                  <Button id={task.id} action="resume" label="恢复" />
                )}
                {task.status !== "cancelled" && (
                  <Button id={task.id} action="cancel" label="取消" danger />
                )}
                {(task.status === "failed" || task.status === "cancelled") && (
                  <Button id={task.id} action="retry" label="重试" />
                )}
                {task.status === "queued" && (
                  <Button id={task.id} action="cancel" label="取消" danger />
                )}
                <button
                  disabled={busy.length > 0}
                  onClick={() => void remove(task.id)}
                  className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-stone-400 hover:border-red-200 hover:text-red-600 disabled:opacity-40"
                >
                  删除
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mx-auto mt-6 max-w-2xl space-y-4">
        <h2 className="text-sm font-semibold text-stone-700">网页监控</h2>
        <div className="flex flex-wrap gap-2">
          <input
            value={watchUrl}
            onChange={(e) => setWatchUrl(e.target.value)}
            placeholder="https://example.com/page"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-stone-500"
          />
          <select
            value={watchCond}
            onChange={(e) => setWatchCond(e.target.value as "change" | "contains")}
            className="rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
          >
            <option value="change">变化时</option>
            <option value="contains">出现关键词</option>
          </select>
          {watchCond === "contains" && (
            <input
              value={watchValue}
              onChange={(e) => setWatchValue(e.target.value)}
              placeholder="关键词"
              className="w-28 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-stone-500"
            />
          )}
          <button
            onClick={() => watchUrl.trim() && void submitMonitor()}
            disabled={!watchUrl.trim()}
            className="rounded-lg bg-stone-800 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          >
            监控
          </button>
        </div>
        <p className="text-xs text-stone-400">
          每 30 分钟检查一次；"变化时"首次检查只建立基线，之后内容变化才通知聊天。
        </p>
        {monitors.length === 0 && (
          <div className="rounded-2xl border border-dashed border-stone-300 py-8 text-center text-sm text-stone-400">
            还没有监控
          </div>
        )}
        {monitors.map((monitor) => (
          <div key={monitor.id} className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-stone-800">{monitor.title}</p>
                <p className="mt-0.5 truncate text-xs text-stone-400">
                  {monitor.url} ·{" "}
                  {monitor.condition === "contains" ? `包含"${monitor.value}"` : "变化"} · 每{" "}
                  {monitor.intervalMinutes} 分钟 · 已查 {monitor.checks} 次
                </p>
                {monitor.error && (
                  <p className="mt-1 text-xs text-red-600">上次抓取失败</p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  monitor.status === "active"
                    ? "bg-blue-50 text-blue-700"
                    : monitor.status === "paused"
                      ? "bg-stone-100 text-stone-600"
                      : "bg-stone-100 text-stone-400"
                }`}
              >
                {monitor.status === "active" ? "监控中" : monitor.status === "paused" ? "已暂停" : "已停止"}
              </span>
            </div>
            <div className="mt-3 flex gap-2">
              {monitor.status === "active" && (
                <button
                  onClick={() => void actMonitor(monitor.id, "pause")}
                  className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-50"
                >
                  暂停
                </button>
              )}
              {monitor.status === "paused" && (
                <button
                  onClick={() => void actMonitor(monitor.id, "resume")}
                  className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-50"
                >
                  恢复
                </button>
              )}
              {monitor.status !== "stopped" && (
                <button
                  onClick={() => void actMonitor(monitor.id, "stop")}
                  className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50"
                >
                  停止
                </button>
              )}
              <button
                onClick={() => void removeMonitor(monitor.id)}
                className="rounded-lg border border-stone-200 px-2.5 py-1 text-xs text-stone-400 hover:border-red-200 hover:text-red-600"
              >
                删除
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
