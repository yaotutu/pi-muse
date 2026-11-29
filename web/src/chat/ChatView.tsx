import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BusinessReference } from "../../../src/shared/business-reference.js";
import type { MessageView, ToolCallView } from "./chat-state";
import { StreamAggregator, projectHistory } from "./chat-state";
import {
  loadHistory,
  resetSession,
  runConversation,
  setMessageReaction,
  setMessageSaved,
  stopConversation,
  ApiError,
} from "../lib/api.js";

const randomRunId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `run-${Date.now()}-${Math.random()}`);

type ForegroundRun = {
  sessionId: string;
  runId: string;
  controller: AbortController;
};

type ChatSession = {
  sessionId: string;
  controller: AbortController;
  historyReady: boolean;
  revision: string;
  run?: ForegroundRun;
};

type ConversationInvalidation = {
  instanceId: string;
  sessionId: string;
  piSessionId: string;
};

const toolLabel = (call: ToolCallView): string => {
  switch (call.name) {
    case "currentTime":
      return "查询当前时间";
    case "agent":
      return "会话通信";
    case "memory":
      return "记忆操作";
    case "memory_search":
      return "检索记忆";
    case "instructions":
      return "会话指令";
    case "schedule":
      return "定时任务";
    case "read":
      return `读取 ${call.args}`;
    case "grep":
      return `搜索 ${call.args}`;
    case "find":
      return `查找 ${call.args}`;
    case "ls":
      return "列出目录";
    case "write":
      return `写入 ${call.args}`;
    case "edit":
      return `编辑 ${call.args}`;
    case "search_web":
      return "网页搜索";
    case "web_fetch":
      return "抓取网页";
    case "get_weather":
      return "查询天气";
    default:
      return call.name;
  }
};

const ToolCard = ({ call }: { call: ToolCallView }) => (
  <div className="my-1 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
    <div className="flex items-center gap-2 text-stone-600">
      <span aria-hidden>🔧</span>
      <span className="font-medium">{toolLabel(call)}</span>
      {call.result === undefined && (
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-blue-500" />
      )}
    </div>
    {call.result !== undefined && (
      <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-all text-stone-500">
        {call.result || "（空结果）"}
      </p>
    )}
  </div>
);

const formatAttachmentSize = (size: number) => size < 1024 ? `${size} B`
  : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KiB`
  : `${(size / (1024 * 1024)).toFixed(1)} MiB`;

const ReferenceText = ({ message, actions }: { message: MessageView; actions: ReferenceActions }) => {
  let end = 0;
  return <p className="whitespace-pre-wrap">
    {message.references?.map((reference) => {
      const open = Object.hasOwn(actions, reference.kind) ? actions[reference.kind] : undefined;
      if (!open) return null;
      const before = message.text.slice(end, reference.start);
      end = reference.end;
      return <Fragment key={reference.start}>
        {before}<button type="button" onClick={() => open(reference)}
          className="inline whitespace-pre-wrap text-left text-blue-700 underline underline-offset-2">{reference.text}</button>
      </Fragment>;
    })}
    {message.text.slice(end)}
  </p>;
};

export type ReferenceActions = Partial<Record<BusinessReference["kind"], (reference: BusinessReference) => void>>;

const MessageBubble = ({
  message,
  canFeedback,
  busy,
  onReaction,
  onSaved,
  referenceActions,
}: {
  message: MessageView;
  canFeedback: boolean;
  busy: boolean;
  onReaction: (reaction: "like" | "dislike" | null) => void;
  onSaved: (saved: boolean) => void;
  referenceActions: ReferenceActions;
}) => {
  const receipt = message.agendaReceipt;
  if (receipt) {
    const labels = {
      item_created: "待办已记录", schedule_created: "日程已安排", reminder_created: "提醒已创建",
      reminder_added: "提醒已添加", item_updated: "事项已更新", item_completed: "事项已完成",
    } satisfies Record<typeof receipt.kind, string>;
    const when = receipt.when && (receipt.when.length === 10 ? receipt.when :
      new Date(receipt.when).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: receipt.timeZone }));
    return (
      <div className="self-start rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm">
        <p className="font-medium">{labels[receipt.kind]}</p>
        <p className="break-words">{receipt.title}</p>
        {when && <p className="text-stone-500">{when}</p>}
      </div>
    );
  }
  const mine = message.role === "user";
  const feedback = message.feedback;
  const liked = feedback?.reaction === "like";
  const disliked = feedback?.reaction === "dislike";
  const saved = feedback?.saved === true;
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${
          mine
            ? "bg-stone-800 text-stone-50"
            : "border border-stone-200 bg-white text-stone-800"
        }`}
      >
        {message.toolCalls.length > 0 && (
          <div className={mine ? "" : "mb-2"}>
            {message.toolCalls.map((call) => (
              <ToolCard key={call.id} call={call} />
            ))}
          </div>
        )}
        {message.text && <ReferenceText message={message} actions={referenceActions} />}
        {!!message.attachments?.length && (
          <div className={`space-y-1.5 ${message.text ? "mt-2" : ""}`}>
            {message.attachments.map((attachment) => (
              // 文件名只进入 React 文本节点；文本正文、HTML 与任何附件 URI 都不执行或请求。
              <div key={attachment.id} className="min-w-0 rounded-lg bg-stone-100 px-2.5 py-2 text-xs text-stone-800">
                <div className="break-all font-medium">{attachment.name}</div>
                <div className="mt-0.5 break-all text-stone-500">
                  {attachment.kind === "image" ? "图片" : "文本"} · {formatAttachmentSize(attachment.size)} · {attachment.mimeType}
                </div>
              </div>
            ))}
          </div>
        )}
        {message.streaming && !message.text && message.toolCalls.length === 0 && (
          <span className="inline-flex gap-1">
            <span className="animate-bounce">·</span>
            <span className="animate-bounce [animation-delay:120ms]">·</span>
            <span className="animate-bounce [animation-delay:240ms]">·</span>
          </span>
        )}
        {canFeedback && message.feedbackAvailable && feedback && !message.streaming && (
          <div className={`mt-2 flex flex-wrap items-center gap-1.5 text-[11px] ${mine ? "justify-end text-stone-300" : "text-stone-500"}`}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onReaction(liked ? null : "like")}
              className={`rounded-full border px-2 py-0.5 transition-colors disabled:opacity-40 ${
                liked
                  ? "border-blue-500 bg-blue-500/20 text-blue-600"
                  : mine
                    ? "border-stone-600 hover:border-stone-400"
                    : "border-stone-200 hover:border-stone-400"
              }`}
            >
              👍 {liked ? "已赞" : "赞"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onReaction(disliked ? null : "dislike")}
              className={`rounded-full border px-2 py-0.5 transition-colors disabled:opacity-40 ${
                disliked
                  ? "border-rose-500 bg-rose-500/20 text-rose-600"
                  : mine
                    ? "border-stone-600 hover:border-stone-400"
                    : "border-stone-200 hover:border-stone-400"
              }`}
            >
              👎 {disliked ? "已踩" : "踩"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onSaved(!saved)}
              className={`rounded-full border px-2 py-0.5 transition-colors disabled:opacity-40 ${
                saved
                  ? "border-amber-500 bg-amber-500/20 text-amber-600"
                  : mine
                    ? "border-stone-600 hover:border-stone-400"
                    : "border-stone-200 hover:border-stone-400"
              }`}
            >
              {saved ? "★ 已收藏" : "☆ 收藏"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const ChatView = ({
  sessionId,
  piSessionId: initialPiSessionId,
  conversationRefreshKey = "0:0",
  conversationUpdates = [],
  referenceActions = {},
  onReset,
}: {
  sessionId?: string;
  piSessionId?: string;
  conversationRefreshKey?: string;
  conversationUpdates?: readonly ConversationInvalidation[];
  referenceActions?: ReferenceActions;
  onReset?: () => void;
}) => {
  const currentSessionId = sessionId || "main";
  const [views, setViews] = useState<MessageView[]>([]);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState<ForegroundRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const [activePiSessionId, setActivePiSessionId] = useState(initialPiSessionId || "");
  const [feedbackBusyIds, setFeedbackBusyIds] = useState<Set<string>>(() => new Set());
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const sessionRef = useRef<ChatSession | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  const conversationRefreshSeen = useRef<string | undefined>(undefined);
  const conversationRefreshPending = useRef(false);
  const seenPiSessionIds = useRef<Set<string>>(new Set<string>());

  const ownsSession = (session: ChatSession) =>
    sessionRef.current === session && !session.controller.signal.aborted;

  const readAuthority = async (session: ChatSession) => {
    const controller = new AbortController();
    historyRequest.current?.abort();
    historyRequest.current = controller;
    // 旧请求即使异步晚回，也不能覆盖新请求或清理它的 loading 状态。
    const ownsHistoryRequest = () =>
      historyRequest.current === controller && !controller.signal.aborted && ownsSession(session);
    session.historyReady = false;
    setLoading(true);
    try {
      const history = await loadHistory(currentSessionId, controller.signal);
      if (!ownsHistoryRequest()) return;
      session.revision = history.revision;
      session.historyReady = true;
      setActivePiSessionId(history.piSessionId ?? "");
      if (history.piSessionId) {
        seenPiSessionIds.current.add(history.piSessionId);
      }
      setViews(projectHistory(history.messages));
      setError("");
    } catch (e) {
      if (ownsHistoryRequest()) {
        session.historyReady = false;
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null;
        if (!controller.signal.aborted && ownsSession(session)) setLoading(false);
      }
    }
  };

  // 每次挂载/切换都创建独立归属对象，避免 A→B→A 时仅比较 sessionId 误认旧请求。
  // layout cleanup 在新界面可交互前撤销归属；abort 只负责停 I/O，归属校验负责拦截已排队回调。
  useLayoutEffect(() => {
    const session: ChatSession = {
      sessionId: currentSessionId,
      controller: new AbortController(),
      historyReady: false,
      revision: "empty",
    };
    sessionRef.current = session;
    setError("");
    setViews([]);
    setDraft("");
    setRunning(null);
    setStopping(false);
    setLoading(true);
    setActivePiSessionId(initialPiSessionId || "");
    setFeedbackBusyIds(new Set());
    void readAuthority(session);
    return () => {
      if (sessionRef.current === session) sessionRef.current = null;
      historyRequest.current?.abort();
      session.controller.abort();
      session.run?.controller.abort();
    };
  }, [currentSessionId]);

  // conversation_updated 只含身份；这里保留草稿和组件归属，用权威 REST 历史替换视图。
  const relevantInvalidation = conversationUpdates.findLast(
    (update) => update.sessionId === currentSessionId,
  );
  useEffect(() => {
    if (conversationRefreshSeen.current === undefined) {
      conversationRefreshSeen.current = conversationRefreshKey;
      return;
    }
    if (conversationRefreshSeen.current === conversationRefreshKey) return;
    conversationRefreshSeen.current = conversationRefreshKey;
    const session = sessionRef.current;
    if (!session || session.sessionId !== currentSessionId) return;
    // 当前会话必须刷新；从未见过的 piSessionId 可能来自远端 reset，也必须回读。
    // 已被当前视图替换掉的旧 piSessionId 只作为迟到帧忽略。
    const staleSession = relevantInvalidation
      && activePiSessionId !== relevantInvalidation.piSessionId
      && seenPiSessionIds.current.has(relevantInvalidation.piSessionId);
    if (staleSession) return;
    // 流式视图仍拥有画面时只标脏；结束后由 finally 补读，避免历史覆盖实时流。
    if (session.run) {
      conversationRefreshPending.current = true;
      return;
    }
    void readAuthority(session);
  }, [conversationRefreshKey, relevantInvalidation, activePiSessionId, currentSessionId]);

  useEffect(() => {
    if (followLatest.current) bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [views]);

  const send = async () => {
    const text = draft.trim();
    const session = sessionRef.current;
    // ref 同步占有 run，防止 React 尚未提交 running 状态时连续 Enter 发出重复请求。
    // 首次历史未成功加载前不允许发送，否则空 历史版本会覆盖不了服务端已有历史。
    if (!text || !session || session.sessionId !== currentSessionId || !session.historyReady || session.run) return;
    followLatest.current = true;
    const run: ForegroundRun = { sessionId: session.sessionId, runId: randomRunId(), controller: new AbortController() };
    session.run = run;
    const ownsRun = () =>
      sessionRef.current === session && !session.controller.signal.aborted && session.run === run;
    setDraft("");
    setError("");
    setStopping(false);
    // 乐观视图：用户消息 + 流式聚合器。
    const optimistic: MessageView = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
      toolCalls: [],
    };
    const aggregator = new StreamAggregator([...views, optimistic]);
    setViews([...aggregator.messages]);
    setRunning(run);
    let restoredDraft = false;
    const restoreDraft = () => {
      if (restoredDraft || !ownsRun()) return;
      restoredDraft = true;
      // 请求未被接纳时恢复原文，同时保留用户运行期间新输入的草稿，不能静默丢消息。
      setDraft((current) => current ? `${text}\n${current}` : text);
    };
    try {
      await runConversation(
        {
          sessionId: run.sessionId,
          runId: run.runId,
          expectedRevision: session.revision,
          message: { id: optimistic.id, content: text },
        },
        (event) => {
          if (!ownsRun() || run.controller.signal.aborted) return;
          aggregator.push(event);
          // 聚合器内部原位修改；拷贝触发渲染。
          setViews([...aggregator.messages]);
          if (event.type === "RUN_ERROR") {
            setError(event.message);
            if (["HISTORY_CONFLICT", "session_locked", "MODEL_NOT_CONFIGURED"].includes(event.code)) restoreDraft();
          }
        },
        run.controller.signal,
      );
    } catch (e) {
      // 用户 Stop 或离开页面属于正常取消，不把 AbortError 显示成模型故障。
      if (ownsRun() && !run.controller.signal.aborted) {
        setError(e instanceof Error ? e.message : String(e));
        if (e instanceof ApiError && [400, 409, 503].includes(e.status)) restoreDraft();
      }
    } finally {
      if (ownsRun()) {
        aggregator.settle();
        setViews([...aggregator.messages]);
        // Stop 只取消本轮流，刷新使用会话级 signal；切换/卸载则两者都取消。
        // 直到刷新结束才释放 run，防止旧 finally 覆盖新一轮视图或 历史版本。
        try {
          const { messages, revision, piSessionId } = await loadHistory(run.sessionId, session.controller.signal);
          if (ownsRun()) {
            session.revision = revision;
            if (piSessionId) {
              seenPiSessionIds.current.add(piSessionId);
              setActivePiSessionId(piSessionId);
            }
            setViews(projectHistory(messages));
          }
        } catch (e) {
          if (ownsRun()) {
            // 刷新失败时保留已展示的结果，但禁止用旧 历史版本继续发送。
            session.historyReady = false;
            setError(e instanceof Error ? e.message : String(e));
          }
        } finally {
          if (ownsRun()) {
            session.run = undefined;
            setRunning(null);
            setStopping(false);
            // 结束同步期间收到的新失效不能被消费后丢掉；这里统一补一次权威读取。
            if (conversationRefreshPending.current) {
              conversationRefreshPending.current = false;
              void readAuthority(session);
            }
          }
        }
      }
    }
  };

  const stop = async (run: ForegroundRun) => {
    const session = sessionRef.current;
    if (!session || session.sessionId !== run.sessionId || session.run !== run) return;
    setStopping(true);
    try {
      // 等待服务端的 abort、结果落盘和通知队列释放；SSE 自然结束后才刷新并允许下一轮。
      // 离开页面仍直接取消本轮流；迟到的显式 Stop 因 runId 不匹配而不会影响新轮。
      await stopConversation(run.sessionId, run.runId, session.controller.signal);
    } catch (e) {
      if (sessionRef.current === session && session.run === run) {
        setError(e instanceof Error ? e.message : String(e));
        setStopping(false);
      }
    }
  };

  const handleResetConfirm = async () => {
    const session = sessionRef.current;
    setResetting(true);
    try {
      await resetSession(currentSessionId);
      const res = await loadHistory(currentSessionId);
      if (res.piSessionId) seenPiSessionIds.current.add(res.piSessionId);
      setActivePiSessionId(res.piSessionId ?? "");
      setViews([]);
      if (session && session.sessionId === currentSessionId) {
        session.revision = "empty";
        session.historyReady = true;
        session.run = undefined;
      }
      setResetDialogOpen(false);
      onReset?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setResetting(false);
    }
  };

  const updateMessageFeedback = async (
    message: MessageView,
    mutate: (piSessionId: string) => Promise<NonNullable<MessageView["feedback"]>>,
  ) => {
    const session = sessionRef.current;
    if (!activePiSessionId || running || feedbackBusyIds.has(message.id)) return;
    const piSessionId = activePiSessionId;
    setFeedbackBusyIds((prev) => new Set(prev).add(message.id));
    setError("");
    try {
      const nextFeedback = await mutate(piSessionId);
      if (!session || !ownsSession(session) || session.sessionId !== currentSessionId) return;
      setViews((prev) =>
        prev.map((item) => (item.id === message.id ? { ...item, feedback: nextFeedback } : item)),
      );
    } catch (e) {
      if (session && ownsSession(session) && session.sessionId === currentSessionId) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setFeedbackBusyIds((prev) => {
        if (!prev.has(message.id)) return prev;
        const next = new Set(prev);
        next.delete(message.id);
        return next;
      });
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* 会话与会话顶栏 */}
      <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-4 py-2 text-xs text-stone-600">
        <div className="flex items-center gap-2 truncate">
          <span className="font-semibold text-stone-700">会话：{currentSessionId}</span>
          {activePiSessionId && (
            <span className="truncate text-stone-400 font-mono text-[11px]" title={`当前会话 ID: ${activePiSessionId}`}>
              · 会话: {activePiSessionId.slice(0, 8)}…
            </span>
          )}
        </div>
        <button
          onClick={() => setResetDialogOpen(true)}
          className="rounded border border-stone-300 bg-white px-2.5 py-1 font-medium text-stone-700 hover:bg-stone-100 transition-colors"
          title="重置当前会话（清空聊天历史，保留工作区与规则）"
        >
          重置会话
        </button>
      </div>

      {/* 重置会话确认弹窗 */}
      {resetDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-base font-semibold text-stone-800">重置当前会话</h2>
            <p className="mt-2 text-xs leading-relaxed text-stone-500">
              重置将清空当前会话的聊天历史及其消息反馈（喜欢、不喜欢、收藏、评论与操作记录），并更新内部聊天身份。<br />
              <strong>公开会话 ID、定时任务和网页监控保留。</strong>
            </p>

            {running && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                ⚠️ 当前会话正在执行中，重置将立即终止正在进行的运行。
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setResetDialogOpen(false)}
                disabled={resetting}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-100 disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={() => void handleResetConfirm()}
                disabled={resetting}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {resetting ? "重置中…" : "确认重置"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5" onScroll={(event) => {
        const { scrollHeight, clientHeight, scrollTop } = event.currentTarget;
        if (clientHeight) followLatest.current = scrollHeight - clientHeight - scrollTop < 48;
      }}>
        {views.length === 0 && !error && (
          <div className="mt-16 text-center text-sm text-stone-400">
            {loading ? "正在加载历史…" : "有什么可以帮你的？"}
          </div>
        )}
        {views.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            referenceActions={referenceActions}
            canFeedback={Boolean(activePiSessionId) && !running}
            busy={feedbackBusyIds.has(message.id)}
            onReaction={(reaction) =>
              void updateMessageFeedback(message, (piSessionId) =>
                setMessageReaction({
                  sessionId: currentSessionId,
                  piSessionId,
                  messageId: message.id,
                  reaction,
                }),
              )
            }
            onSaved={(saved) =>
              void updateMessageFeedback(message, (piSessionId) =>
                setMessageSaved({
                  sessionId: currentSessionId,
                  piSessionId,
                  messageId: message.id,
                  saved,
                }),
              )
            }
          />
        ))}
        {error && (
          <div className="mx-auto max-w-[85%] rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-600">
            {error}
          </div>
        )}
        <div ref={bottom} />
      </div>
      <div className="border-t border-stone-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder="输入消息，Enter 发送"
            rows={Math.min(4, Math.max(1, draft.split("\n").length))}
            className="flex-1 resize-none rounded-xl border border-stone-300 px-3 py-2 text-[15px] outline-none focus:border-stone-500"
          />
          {running ? (
            <button
              onClick={() => void stop(running)}
              disabled={stopping}
              className="rounded-xl bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-40"
            >
              {stopping ? "停止中…" : "停止"}
            </button>
          ) : (
            <button
              onClick={() => void send()}
              disabled={!draft.trim() || loading || !sessionRef.current?.historyReady}
              className="rounded-xl bg-stone-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              发送
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
