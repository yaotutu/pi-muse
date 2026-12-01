import { useEffect, useState } from "react";
import {
  addMemory,
  ApiError,
  editMemory,
  forgetMemory,
  getSessionSnapshot,
  getMemory,
  getDreamOverview,
  updateDream,
  runDream,
  resolveDreamPending,
  getProfile,
  getAssistantInstructions,
  listMemories,
  saveIdentity,
  saveProfile,
  saveAssistantInstructions,
  type DreamOverviewDto,
  type IdentityDto,
  type MemoryDto,
  type ProfileDto,
  type ProfileField,
} from "../lib/api";

const TONES: { value: string; label: string }[] = [
  { value: "warm", label: "温和" },
  { value: "concise", label: "简洁" },
  { value: "thoughtful", label: "细致" },
];

const TARGET_LABELS: Record<"user" | "soul" | "instructions" | "memory", string> = {
  user: "USER.md（用户画像）",
  soul: "SOUL.md（助手人设）",
  instructions: "助手指令",
  memory: "memory.json（长期记忆）",
};

/** 设置页：身份、按需检索记忆、SOUL/USER 人设、助手指令与 Dream 后台记忆整理。 */
export const SettingsView = () => {
  const [identity, setIdentity] = useState<IdentityDto | null>(null);
  const [memories, setMemories] = useState<MemoryDto[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ original: MemoryDto; text: string } | null>(null);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [memoryConflict, setMemoryConflict] = useState<{ id: string; latest?: MemoryDto; readError?: string } | null>(null);
  const [profile, setProfile] = useState<{ original: ProfileDto; draft: ProfileDto } | null>(null);
  const [profileBusy, setProfileBusy] = useState<ProfileField | null>(null);
  const [profileConflicts, setProfileConflicts] = useState<Partial<Record<ProfileField, { current?: string; unknownSave: boolean }>>>({});
  const [instructions, setInstructions] = useState<{ original: string; draft: string } | null>(null);
  const [instructionsBusy, setInstructionsBusy] = useState(false);
  const [instructionsReview, setInstructionsReview] = useState<{ current?: string; unknownSave: boolean } | null>(null);
  const [dreamOverview, setDreamOverview] = useState<DreamOverviewDto | null>(null);
  const [pendingTargets, setPendingTargets] = useState<
    Record<string, "user" | "soul" | "instructions" | "memory">
  >({});
  const [runningDream, setRunningDream] = useState(false);
  const [notice, setNotice] = useState("");

  const flash = (message: string) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 2500);
  };

  const reloadMemories = (query = searchQuery) => {
    void listMemories(query).then(setMemories, (e: Error) => flash(e.message));
  };

  const readMemoryConflict = async (id: string) => {
    try {
      setMemoryConflict({ id, latest: await getMemory(id) });
    } catch (error) {
      const readError = error instanceof ApiError && error.status === 404 ? "记忆已删除" : "无法读取当前版本";
      setMemoryConflict({ id, readError });
    }
  };

  const mutateMemory = async (id: string, action: () => Promise<unknown>, onSuccess: () => void) => {
    setMemoryBusy(true);
    try {
      await action();
      setMemoryConflict(null);
      onSuccess();
      reloadMemories();
    } catch (error) {
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        setMemoryConflict({ id });
        await readMemoryConflict(id);
        reloadMemories();
      } else {
        flash(error instanceof Error ? error.message : "操作失败");
      }
    } finally {
      setMemoryBusy(false);
    }
  };

  const readProfileConflict = async (field: ProfileField, unknownSave = false) => {
    setProfileConflicts((previous) => ({ ...previous, [field]: { unknownSave } }));
    try {
      const current = (await getProfile())[field];
      setProfileConflicts((previous) => ({ ...previous, [field]: { current, unknownSave } }));
    } catch (error) {
      flash(error instanceof Error ? error.message : "无法读取当前人设");
    }
  };

  const persistProfile = async (field: ProfileField) => {
    if (!profile || profileBusy) return;
    const conflict = profileConflicts[field];
    setProfileBusy(field);
    try {
      if (conflict && conflict.current === undefined) {
        await readProfileConflict(field, conflict.unknownSave);
        return;
      }
      const text = profile.draft[field];
      await saveProfile({ field, text, expectedText: conflict?.current ?? profile.original[field] });
      setProfile((state) => state && ({ ...state, original: { ...state.original, [field]: text } }));
      setProfileConflicts((previous) => ({ ...previous, [field]: undefined }));
      flash("人设已保存，下一轮对话生效");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await readProfileConflict(field);
      } else if (!(error instanceof ApiError) || error.status >= 500) {
        await readProfileConflict(field, true);
      } else {
        flash(error instanceof Error ? error.message : "保存失败");
      }
    } finally {
      setProfileBusy(null);
    }
  };

  const readInstructionsReview = async (unknownSave: boolean) => {
    setInstructionsBusy(true);
    setInstructionsReview({ unknownSave });
    try {
      const { instructions: current } = await getAssistantInstructions();
      setInstructionsReview({ current, unknownSave });
    } catch (error) {
      flash(error instanceof Error ? error.message : "无法读取当前助手指令");
    } finally {
      setInstructionsBusy(false);
    }
  };

  const persistInstructions = async () => {
    if (!instructions || instructionsBusy || instructionsReview) return;
    setInstructionsBusy(true);
    try {
      await saveAssistantInstructions(instructions.draft, instructions.original);
      setInstructions((state) => state && ({ ...state, original: instructions.draft }));
      flash("助手指令已保存，下一轮对话生效");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await readInstructionsReview(false);
      } else if (!(error instanceof ApiError) || error.status >= 500) {
        await readInstructionsReview(true);
      } else {
        flash(error.message);
      }
    } finally {
      setInstructionsBusy(false);
    }
  };

  const loadInstructions = () => {
    setInstructionsBusy(true);
    void getAssistantInstructions().then(
      ({ instructions: current }) => setInstructions((state) => state ?? { original: current, draft: current }),
      (e: Error) => flash(e.message),
    ).finally(() => setInstructionsBusy(false));
  };

  const reload = () => {
    void getSessionSnapshot().then((data) => {
      setIdentity(data.identity);
    });
    reloadMemories();
    void getProfile().then((data) => setProfile({ original: data, draft: data }), (e: Error) => flash(e.message));
    loadInstructions();
    void getDreamOverview().then(setDreamOverview);

  };

  useEffect(reload, []);

  const latestMemory = memoryConflict?.latest;

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-2xl space-y-6">
        {notice && (
          <div className="rounded-lg bg-green-50 px-3 py-2 text-center text-sm text-green-700">
            {notice}
          </div>
        )}

        {identity && (
          <section className="rounded-2xl border border-stone-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-stone-700">身份</h2>
            <div className="mt-3 flex items-center gap-3">
              <label className="text-sm text-stone-600">名字</label>
              <input
                value={identity.name}
                onChange={(e) => setIdentity({ ...identity, name: e.target.value })}
                className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-stone-500"
              />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <label className="text-sm text-stone-600">语气</label>
              {TONES.map((tone) => (
                <button
                  key={tone.value}
                  onClick={() => setIdentity({ ...identity, tone: tone.value })}
                  className={`rounded-lg px-3 py-1.5 text-sm ${
                    identity.tone === tone.value
                      ? "bg-stone-800 text-white"
                      : "border border-stone-300 text-stone-600 hover:bg-stone-50"
                  }`}
                >
                  {tone.label}
                </button>
              ))}
            </div>
            <button
              onClick={() =>
                void saveIdentity(identity).then(
                  () => flash("身份已保存，下一轮对话生效"),
                  (e: Error) => flash(e.message),
                )
              }
              className="mt-4 rounded-lg bg-stone-800 px-4 py-1.5 text-sm font-medium text-white hover:bg-stone-700"
            >
              保存身份
            </button>
          </section>
        )}

        <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h2>助手指令</h2>
          <p className="text-xs">所有会话从下一轮起使用已保存的指令。</p>
          {instructions && (
            <textarea aria-label="助手指令草稿" className="w-full border p-2" rows={8} value={instructions.draft}
              onChange={(e) => setInstructions({ ...instructions, draft: e.target.value })} />
          )}
          {instructionsReview && (
            <div className="space-y-2 rounded border border-amber-300 p-3 text-sm" role="region" aria-label="核对助手指令">
              <p role="status">{instructionsReview.unknownSave ? "保存结果未确认。" : "助手指令已在别处更新。"}请核对服务端原文，草稿已保留。</p>
              {instructionsReview.current === undefined ? (
                <button disabled={instructionsBusy} onClick={() => void readInstructionsReview(instructionsReview.unknownSave)}>重新读取原文</button>
              ) : (
                <>
                  <p>服务端当前原文</p>
                  <pre className="whitespace-pre-wrap break-words">{instructionsReview.current || "（空）"}</pre>
                  <button disabled={instructionsBusy} onClick={() => {
                    const current = instructionsReview.current;
                    if (current === undefined) return;
                    setInstructions((state) => state && ({ ...state, original: current }));
                    setInstructionsReview(null);
                  }}>已核对，继续编辑草稿</button>
                </>
              )}
            </div>
          )}
          {instructions ? (
            <button disabled={instructionsBusy || !!instructionsReview} className="disabled:opacity-50" onClick={() => void persistInstructions()}>保存指令</button>
          ) : (
            <button disabled={instructionsBusy} onClick={loadInstructions}>读取指令</button>
          )}
        </section>
        {dreamOverview && (
          <section className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
            <h2>Dream 全局记忆整理（每 {dreamOverview.intervalHours} 小时）</h2>
            <label><input type="checkbox" checked={dreamOverview.enabled} onChange={(e) => void updateDream({ enabled: e.target.checked }).then(setDreamOverview, (e: Error) => flash(e.message))} />启用后台整理</label>
            <button disabled={runningDream} onClick={() => { setRunningDream(true); void runDream().then(setDreamOverview, (e: Error) => flash(e.message)).finally(() => setRunningDream(false)); }}>{runningDream ? "整理中" : "立即整理"}</button>
            {dreamOverview.lastRun && <p>最近结果：{dreamOverview.lastRun.status} · {dreamOverview.lastRun.processed} 条 {dreamOverview.lastRun.error}</p>}
            {dreamOverview.pending.map((item) => <div className="border p-2" key={item.id}>
              {item.memoryChange ? (
                <dl>
                  <dt>修改前</dt>
                  <dd className="whitespace-pre-wrap">{item.memoryChange.expectedVersion.text}</dd>
                  <dt>修改后</dt>
                  <dd className="whitespace-pre-wrap">{item.memoryChange.op === "delete" ? "删除此记忆" : item.text}</dd>
                </dl>
              ) : <p className="whitespace-pre-wrap">{item.text}</p>}
              <select aria-label="建议归属" disabled={Boolean(item.memoryChange)} value={pendingTargets[item.id] ?? item.suggestedTarget} onChange={(e) => setPendingTargets({ ...pendingTargets, [item.id]: e.target.value as "user" | "soul" | "instructions" | "memory" })}>{Object.entries(TARGET_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <button onClick={() => void resolveDreamPending(item.id, { action: "apply", target: item.memoryChange ? undefined : pendingTargets[item.id] ?? item.suggestedTarget }).then(setDreamOverview, (e: Error) => flash(e.message))}>应用</button>
              <button onClick={() => void resolveDreamPending(item.id, { action: "dismiss" }).then(setDreamOverview, (e: Error) => flash(e.message))}>忽略</button>
            </div>)}
          </section>
        )}

        <section className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-stone-700">长期记忆（沉淀库）</h2>
          <p className="mt-1 text-xs text-stone-400">
            按需通过 memory_search 检索，不再每轮全量携带；也可对助手说“记住/忘掉 …”。
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                reloadMemories(e.target.value);
              }}
              placeholder="按关键词检索记忆…"
              className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-stone-500"
            />
          </div>
          {memoryConflict && (
            <div role="status" className="mt-3 space-y-2 rounded-lg border border-amber-200 p-3 text-sm">
              <p>{memoryConflict.readError ?? "记忆已变更，请查看当前版本。"}</p>
              {latestMemory && (
                <p className="whitespace-pre-wrap">{latestMemory.text}</p>
              )}
              {!latestMemory && (
                <button
                  disabled={memoryBusy}
                  onClick={() => {
                    setMemoryBusy(true);
                    void readMemoryConflict(memoryConflict.id).finally(() => setMemoryBusy(false));
                  }}
                  className="rounded border border-stone-300 px-3 py-1 text-xs"
                >
                  重新读取当前版本
                </button>
              )}
              {editing && latestMemory && (
                <button
                  disabled={memoryBusy}
                  onClick={() => {
                    setEditing({ ...editing, original: latestMemory });
                    setMemoryConflict(null);
                  }}
                  className="rounded border border-stone-300 px-3 py-1 text-xs"
                >
                  以当前版本为基准继续编辑
                </button>
              )}
              {!editing && (
                <button
                  disabled={memoryBusy}
                  onClick={() => { setMemoryConflict(null); reloadMemories(); }}
                  className="rounded border border-stone-300 px-3 py-1 text-xs"
                >
                  取消删除
                </button>
              )}
              {!editing && latestMemory && (
                <button
                  disabled={memoryBusy}
                  onClick={() => void mutateMemory(latestMemory.id, () => forgetMemory(latestMemory.id, latestMemory), () => flash("已删除"))}
                  className="rounded border border-red-200 px-3 py-1 text-xs text-red-600"
                >
                  删除当前版本
                </button>
              )}
            </div>
          )}
          {editing && (
            <div className="mt-3 space-y-2 rounded-lg border border-stone-200 p-3 text-sm">
              <textarea
                aria-label="记忆草稿"
                value={editing.text}
                disabled={memoryBusy}
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                rows={2}
                className="w-full resize-none rounded border border-stone-300 px-2 py-1 text-sm outline-none focus:border-stone-500"
              />
              <div className="flex gap-2">
                <button
                  disabled={memoryBusy || memoryConflict?.id === editing.original.id}
                  onClick={() => void mutateMemory(
                    editing.original.id,
                    () => editMemory(editing.original.id, editing.text, editing.original),
                    () => { setEditing(null); flash("已修改"); },
                  )}
                  className="rounded bg-stone-800 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  保存
                </button>
                <button
                  disabled={memoryBusy}
                  onClick={() => { setEditing(null); setMemoryConflict(null); }}
                  className="rounded border border-stone-300 px-3 py-1 text-xs text-stone-600"
                >
                  取消
                </button>
              </div>
            </div>
          )}
          <div className="mt-3 space-y-2">
            {memories.length === 0 && (
              <p className="py-2 text-center text-sm text-stone-400">还没有匹配的记忆</p>
            )}
            {memories.filter((memory) => memory.id !== editing?.original.id).map((memory) => (
              <div key={memory.id} className="flex items-start justify-between gap-3 rounded-lg border border-stone-200 px-3 py-2 text-sm">
                <p className="whitespace-pre-wrap text-stone-700">{memory.text}</p>
                <div className="flex shrink-0 gap-1">
                  <button
                    disabled={memoryBusy || editing !== null}
                    onClick={() => { setMemoryConflict(null); setEditing({ original: memory, text: memory.text }); }}
                    className="rounded border border-stone-300 px-2 py-0.5 text-xs text-stone-600 hover:bg-stone-50 disabled:opacity-50"
                  >
                    编辑
                  </button>
                  <button
                    disabled={memoryBusy || editing !== null || memoryConflict?.id === memory.id}
                    onClick={() => void mutateMemory(memory.id, () => forgetMemory(memory.id, memory), () => flash("已删除"))}
                    className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    忘记
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.trim())
                  void addMemory(draft.trim()).then(
                    () => {
                      setDraft("");
                      reloadMemories();
                      flash("已记住");
                    },
                    (err: Error) => flash(err.message),
                  );
              }}
              placeholder="记住一些关于我的事…"
              className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-stone-500"
            />
            <button
              onClick={() =>
                draft.trim() &&
                void addMemory(draft.trim()).then(
                  () => {
                    setDraft("");
                    reloadMemories();
                    flash("已记住");
                  },
                  (err: Error) => flash(err.message),
                )
              }
              className="rounded-lg bg-stone-800 px-4 py-1.5 text-sm font-medium text-white"
            >
              记住
            </button>
          </div>
        </section>

        {profile && (
          <section className="rounded-2xl border border-stone-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-stone-700">人设文件（SOUL / USER）</h2>
            <p className="mt-1 text-xs text-stone-400">
              自由文本，每轮注入 system prompt；清空内容等于移除该段人设。
            </p>
            {(
              [
                { key: "soul", label: "SOUL.md（助手性格）" },
                { key: "user", label: "USER.md（用户画像）" },
              ] as const
            ).map(({ key, label }) => {
              const conflict = profileConflicts[key];
              return (
                <div key={key} className="mt-3">
                  <label htmlFor={`profile-${key}`} className="text-xs font-medium text-stone-500">{label}</label>
                  <textarea
                    id={`profile-${key}`}
                    value={profile.draft[key]}
                    onChange={(e) => {
                      const text = e.target.value;
                      setProfile((state) => state && ({ ...state, draft: { ...state.draft, [key]: text } }));
                    }}
                    rows={6}
                    className="mt-1 w-full resize-y rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs leading-relaxed outline-none focus:border-stone-500"
                  />
                  {conflict && (
                    <div role="status" className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                      <p>{conflict.unknownSave ? "保存结果未确认，草稿已保留。" : "服务器内容已变更，草稿已保留。"}</p>
                      {conflict.current !== undefined && (
                        <>
                          <p className="mt-2 font-medium">服务器当前内容</p>
                          <pre className="max-h-48 overflow-auto whitespace-pre-wrap">{conflict.current || "（空）"}</pre>
                        </>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={profileBusy !== null || (!conflict && profile.original[key] === profile.draft[key])}
                    onClick={() => void persistProfile(key)}
                    className="mt-2 rounded-lg bg-stone-800 px-4 py-1.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
                  >
                    {profileBusy === key ? "处理中…" : conflict ? (conflict.current === undefined ? "重新读取服务器内容" : "保存草稿") : `保存 ${key.toUpperCase()}`}
                  </button>
                </div>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
};
