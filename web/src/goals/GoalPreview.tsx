import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, getGoal, type GoalDto } from "../lib/api";
import { statusBadge } from "./GoalsView";

export const GoalPreview = ({ id, title, refreshKey, onClose, onDetails }: {
  id: string;
  title: string;
  refreshKey: number;
  onClose: () => void;
  onDetails: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<{ goal: GoalDto } | { error: string }>();

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getGoal(id, controller.signal).then((goal) => {
      if (!controller.signal.aborted) setState({ goal });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setState({ error: error instanceof ApiError && error.status === 404 ? "目标已不存在。" : "暂时无法读取目标。" });
    });
    return () => controller.abort();
  }, [id, refreshKey]);

  const goal = state && "goal" in state ? state.goal : undefined;
  return (
    <dialog ref={dialog} aria-labelledby="goal-preview-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto h-80 max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md rounded-2xl bg-white p-0 text-stone-800 shadow-xl backdrop:bg-black/40">
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <h2 id="goal-preview-title" className="break-words text-lg font-semibold">{goal?.title ?? title}</h2>
          {goal ? (
            <>
              <p className="text-sm text-stone-600">{statusBadge[goal.status].text} · {goal.category}</p>
              {goal.description && <p className="whitespace-pre-wrap break-words text-sm">{goal.description}</p>}
              {goal.milestones.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {goal.milestones.map((milestone) => (
                    <li key={milestone.id} className="break-words">{milestone.done ? "已完成" : "待完成"} · {milestone.title}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-stone-600">{state && "error" in state ? state.error : "正在读取目标…"}</p>
          )}
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-stone-200 px-5 py-3">
          <button type="button" autoFocus onClick={onClose} className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm">关闭</button>
          <button type="button" disabled={!goal} onClick={onDetails}
            className="rounded-lg bg-stone-800 px-3 py-1.5 text-sm text-white disabled:opacity-40">查看详情</button>
        </div>
      </div>
    </dialog>
  );
};
