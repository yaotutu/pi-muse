import { useEffect, useState } from "react";
import {
  controlJob,
  deleteJob,
  listJobs,
  stopConversation,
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
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void listJobs(undefined, signal).then((jobs) => {
      if (signal.aborted) return;
      setTasks(jobs);
      setReadError("");
    }, () => {
      if (!signal.aborted) setReadError("无法读取定时任务");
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

  const stop = async (sessionId: string, runId: string) => {
    setBusy(runId);
    try {
      await stopConversation(sessionId, runId);
      setError("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "停止失败");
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
          在所属会话里请助手安排定时任务。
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
          const { lastRunId, originSessionId } = task;
          const canStop = lastRunId && originSessionId && (task.lastRunStatus === "running" || task.lastRunStatus === "queued");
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
                <details className="mt-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-600">
                  <summary className="cursor-pointer">执行结果</summary>
                  <p className="mt-2 whitespace-pre-wrap break-words">{task.lastResult}</p>
                </details>
              )}
              {task.error && (
                <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
                  {task.error}
                </p>
              )}
              <div className="mt-3 flex gap-2">
                {task.enabled && (
                  <Button id={task.id} action="pause" label="暂停" />
                )}
                {task.status === "paused" && (
                  <Button id={task.id} action="resume" label="恢复" />
                )}
                {(task.enabled || task.status === "paused") && (
                  <Button id={task.id} action="cancel" label="取消" danger />
                )}
                {(task.status === "failed" || (task.status === "cancelled" && task.lastRunStatus === "cancelled")) && (
                  <Button id={task.id} action="retry" label="重试" />
                )}
                {canStop && (
                  <button
                    type="button"
                    disabled={busy.length > 0}
                    onClick={() => void stop(originSessionId, lastRunId)}
                    className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    停止本次执行
                  </button>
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

    </div>
  );
};
