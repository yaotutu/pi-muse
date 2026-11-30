import { capabilities, supportsBusinessReference, type CapabilityBackgrounds, type CapabilityServices } from "../modules/catalog.js";
import { createPlaywrightBrowserDriver, createBrowserDownloadStore } from "../modules/browser/index.js";
import { createCompanionStore } from "../modules/companions/index.js";
import { createDreamProposer } from "../modules/dream/index.js";
import { createHabitConsolidationRunner } from "../modules/habits/index.js";
import { createIdentityRepository } from "../modules/identity/index.js";
import { createInformationBriefingRunner, createInformationRunner } from "../modules/information/index.js";
import { createMemoryRepository } from "../modules/memory/index.js";
import { createOpenMeteoTransport } from "../modules/weather/index.js";
import { createHttpWebTransport } from "../modules/web/index.js";
import { createAndroidReleaseMirror } from "../releases/android-release-mirror.js";
import { createSessionRepository, createSessionStorage, initializeMainSession } from "../conversation/sessions/storage/session-repository.js";
import { createSessionService } from "../conversation/sessions/service.js";
import { join } from "node:path";
import { readdir, stat } from "node:fs/promises";
import { createAuth } from "../http/auth/token-service.js";
import type { Config } from "../config/load-config.js";
import { createConversation } from "../conversation/domain/conversation-service.js";
import { createSessionHub } from "../conversation/domain/conversation-hub.js";
import { createActionService } from "../approvals/domain/action-service.js";
import { createNotificationService, type SystemNotificationDelivery } from "../notifications/domain/notification-service.js";
import { createNotificationRepository } from "../notifications/storage/notification-repository.js";
import { createSkillsService } from "../agent/skills/domain/service.js";
import { readProfileFile, writeProfileFile } from "../workspace/storage/profile-files.js";
import { inspectProfileFile, readResolvedProfileFile } from "../workspace/storage/workspace-document-includes.js";
import { createActionRepository } from "../approvals/storage/action-repository.js";
import { createSkillRepository } from "../agent/skills/storage/skill-repository.js";
import { createMessageFeedbackSession } from "../conversation/messages/service.js";
import { createMessageFeedbackRepository } from "../conversation/messages/storage/message-feedback-repository.js";
import {
  createSubagentRegistry,
  type SubagentRegistry,
} from "../agent/subagents/domain/registry.js";
import { createBuiltinSubagents } from "../agent/subagents/catalog.js";
import { createSubagentSettingsRepository } from "../agent/subagents/storage/subagent-settings-repository.js";
import { openSqliteDatabase } from "../storage/sqlite-database.js";
import { ensureSqliteModules } from "../storage/sqlite-modules.js";
import { mainSqliteModules } from "../storage/sqlite-registry.js";
import { createDatabaseToolStore } from "../agent/tools/database/storage/database-tool-store.js";
import { createDatabaseService } from "../agent/tools/database/domain/database-service.js";
import { createHttpApp } from "../http/app.js";
import { createDataLayout, ensureLayout, initializeWorkspaceDocuments, sessionHistoryDir } from "../storage/data-layout.js";
import { createSessionHistory } from "../conversation/runtime/session-history.js";
import { ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";
import { openPi, type PiDeps } from "../agent/runtime/session-factory.js";
import { createScheduledRuns } from "../executions/domain/scheduled-runs.js";
import { createScheduledRunRepository } from "../executions/storage/scheduled-run-repository.js";
import { MAX_CURRENT_RUNS } from "../conversation/domain/session-status.js";
import { createPiExecution } from "../conversation/runtime/execution.js";
import type { ServiceContainer } from "./types.js";
import { createToolPresentation } from "../conversation/ag-ui/tool-presentation.js";
import { createWorkspaceEvents } from "../workspace/domain/workspace-events.js";
import { loadSessionRecency } from "../conversation/sessions/storage/session-recency.js";
import { createWorkspaceFileService } from "../workspace/domain/files-service.js";
import { workspaceFileCommits } from "../workspace/storage/file-commit-queue.js";
import { createWorkspaceFileStore } from "../workspace/storage/files-store.js";
import { createMcpAssistantOverridesRepository, createMcpRepository, createSubagentMcpOverridesRepository } from "../agent/mcp/storage/mcp-repository.js";
import { createPiMcpConnector } from "../agent/mcp/pi-mcp-connector.js";
import { createMcpService } from "../agent/mcp/domain/service.js";
import { serviceVersion } from "./service-version.js";
import { readAssistantInstructions, writeAssistantInstructions } from "../agent/instructions/storage/assistant-instructions.js";
import { readDreamTranscript } from "../conversation/runtime/session-history.js";
import { createModelTraceReader } from "../agent/traces/reader.js";
import { createModelTraceProxy } from "../agent/traces/proxy.js";
import { withModelTraceExecution } from "../agent/traces/context.js";

/** 未显式覆盖默认窗口时，启动期尝试向 OpenAI 兼容网关的 /models 查询真实 contextWindow。 */
const probeUpstreamContextWindow = async (config: Config): Promise<number> => {
  if (!config.configured || !config.baseUrl || !config.modelId || config.contextWindow !== 128_000) {
    return config.contextWindow;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_000);
  timer.unref?.();
  try {
    const response = await fetch(`${config.baseUrl.replace(/\/+$/, "")}/models`, {
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
      signal: controller.signal,
    });
    if (!response.ok) return config.contextWindow;
    const payload = await response.json() as { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
    const matched = list.find((item) => item?.id === config.modelId);
    const candidate = matched?.context_window ?? matched?.context_length ?? matched?.max_input_tokens;
    if (
      typeof candidate === "number" &&
      Number.isInteger(candidate) &&
      candidate > config.maxTokens &&
      candidate <= 10_000_000
    ) {
      return candidate;
    }
  } catch {
    // 网关不支持 /models 或离线启动时回落到配置值。
  } finally {
    clearTimeout(timer);
  }
  return config.contextWindow;
};

/**
 * 应用唯一的运行时组装入口。
 *
 * HTTP、调度器和 pi 都共享这里创建的 memory/jobs/conversation 实例，
 * 避免未来因重复创建 store 而出现两把写锁或两份会话状态。
 */
export const createService = async (rawConfig: Config, options: {
  sharedSkillsDir?: string;
  probeModelWindow?: boolean;
  systemNotificationDelivery?: SystemNotificationDelivery;
} = {}): Promise<ServiceContainer & {
  app: Awaited<ReturnType<typeof createHttpApp>>;
  close: () => Promise<void>;
}> => {
  const effectiveContextWindow = options.probeModelWindow
    ? await probeUpstreamContextWindow(rawConfig)
    : rawConfig.contextWindow;
  const config: Config = effectiveContextWindow === rawConfig.contextWindow
    ? rawConfig
    : { ...rawConfig, contextWindow: effectiveContextWindow };
  const layout = createDataLayout(config.dataDir);
  await ensureLayout(layout);
  await initializeWorkspaceDocuments(layout);

  const auth = await createAuth(config, layout);
  const recency = await loadSessionRecency(join(layout.stateDir, "session-recency.json"));
  const workspaceEvents = createWorkspaceEvents(recency);
  const workspaceCommits = workspaceFileCommits;

  // main.sqlite 统一管理定时任务、审批、短信与 Dream 机器状态
  const mainDatabase = await openSqliteDatabase(layout.mainDatabaseFile);
  await mainDatabase.serialize(() => ensureSqliteModules(mainDatabase, mainSqliteModules));

  // 记忆与身份是两个独立文件
  const memoryRepository = createMemoryRepository(layout.memoryMarkdownFile);
  const identityRepository = createIdentityRepository(layout.identityFile);
  const identity = capabilities.identity.createService(identityRepository, {
    // SOUL/USER 文件实现放 storage adapter；空内容写空文件（等于清空人设）。
    read: (which) => readProfileFile(which === "soul" ? layout.soulFile : layout.userFile, layout.workspaceDir),
    write: (which, content) =>
      writeProfileFile(which === "soul" ? layout.soulFile : layout.userFile, content, undefined, layout.workspaceDir),
  });
  const memory = capabilities.memory.createService(memoryRepository, identity);
  const scheduledRunRepository = createScheduledRunRepository(mainDatabase);
  const jobs = capabilities.jobs.createService(
    capabilities.jobs.sqlite.createRepository(mainDatabase, workspaceEvents.schedulesChanged),
    scheduledRunRepository.latestForJob,
  );
  await jobs.reconcileOnStart();
  const presentation = createToolPresentation(config.presentation);
  // Web 工具是只读能力；未启用时不创建 transport，也不向 pi 声明工具。
  const weather = config.weather.enabled
    ? capabilities.weather.createService(createOpenMeteoTransport(config.web), {
        defaultCity: config.weather.defaultCity,
      })
    : undefined;
  const web = config.web.enabled
    ? capabilities.web.createService(createHttpWebTransport(config.web), {
        searchResults: config.web.searchResults,
        maxSearchResults: 10,
        maxContentChars: config.web.maxContentChars,
      })
    : undefined;
  // 浏览器懒启动：仅配置开启且第一次标签/帧流/Agent 工具需要时才拉起真实 GUI Chrome。
  let browser: ReturnType<typeof capabilities.browser.createService> | undefined;
  if (config.browser.enabled) {
    const browserDownloads = createBrowserDownloadStore(layout.browserDownloadsDir);
    await browserDownloads.reconcileOnStart();
    browser = capabilities.browser.createService(
      createPlaywrightBrowserDriver({
        profileDir: layout.browserProfileDir,
        executablePath: config.browser.executablePath,
        cdpUrl: config.browser.cdpUrl,
        allowPrivateTargets: config.browser.allowPrivateTargets,
        timeoutMs: config.browser.timeoutMs,
      }),
      browserDownloads,
      {
        onStateChange: (scope, handoff) => workspaceEvents.browserChanged(scope, handoff),
      },
    );
  }
  const notifications = createNotificationService(createNotificationRepository(mainDatabase), {
    onChanged: workspaceEvents.notificationChanged,
    system: options.systemNotificationDelivery,
    conversation: async ({ id, title, body }, signal) => {
      // 通知投递在会话中心就绪后才启动，等待消息写入期间允许会话重置和关闭。
      const target = await conversationHub.findSession("main");
      if (!target) throw new Error("Main conversation is not available");
      await target.notify(body ? `${title}\n\n${body}` : title, id, { signal });
      return "delivered";
    },
  });
  const agenda = capabilities.agenda.createService(
    capabilities.agenda.sqlite.createRepository(mainDatabase, notifications.publishWith),
    { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, onChanged: () => { workspaceEvents.agendaChanged(); workspaceEvents.schedulesChanged(); } },
  );
  const actions = createActionService(createActionRepository(mainDatabase), { onChange: (action) => workspaceEvents.approvalChanged(action) });
  const skills = createSkillsService(createSkillRepository(layout, options.sharedSkillsDir));
  const messageFeedbackRepository = createMessageFeedbackRepository(mainDatabase);
  const habitsRepository = capabilities.habits.sqlite.createRepository(mainDatabase);
  const dreamRepository = capabilities.dream.sqlite.createRepository(mainDatabase);
  const informationRepository = capabilities.information.sqlite.createRepository(mainDatabase);
  const sessionRepository = createSessionRepository(layout.sessionIndexFile);
  const sessionStorage = createSessionStorage(layout);
  await initializeMainSession(sessionRepository, sessionStorage);
  let information: Awaited<ReturnType<typeof capabilities.information.createService>> | undefined;
  let subagents: SubagentRegistry | undefined;
  const mcp = createMcpService({
    repository: createMcpRepository(layout),
    assistantOverridesRepository: createMcpAssistantOverridesRepository(layout),
    subagentOverridesRepository: createSubagentMcpOverridesRepository(layout),
    connector: createPiMcpConnector({
      workspaceDir: layout.workspaceDir,
      version: (await serviceVersion).version,
    }),
  });

  // 多会话：每个 agent 惰性创建独立的 pi 会话树；用户级能力（memory/jobs/工具）共享。
  // pi runtime 全进程一份：provider 与 runtime key 注册一次，所有线程共用；
  // 每轮会话重建只会重复读 auth 文件与注册表，无收益。
  const modelRuntime = await ModelRuntime.create({
    authPath: layout.piAuthFile,
    modelsPath: null,
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  // 模型调用全量追踪：注册给 runtime 的 baseUrl 指向本进程内回环记录代理，
  // 代理再原样转发真实 baseUrl。traces.enabled=false（或未配置模型）时不建代理、
  // 不写任何文件，provider 注册与请求行为和原先完全一致。记录代理只绑定
  // 127.0.0.1 随机端口，不进入对外监听；后续组装失败时由各 catch 显式关闭。
  let modelTrace: Awaited<ReturnType<typeof createModelTraceProxy>> | undefined;
  if (config.configured) {
    const runtimeApiKey = config.apiKey || "local-no-key";
    if (config.traces.enabled) {
      modelTrace = await createModelTraceProxy({
        upstreamBaseUrl: config.baseUrl!,
        runtimeApiKey,
        dir: layout.tracesDir,
        maxTotalBytes: config.traces.maxTotalBytes,
      });
    }
    try {
      modelRuntime.registerProvider("personal", {
        baseUrl: modelTrace ? modelTrace.providerBaseUrl : config.baseUrl,
        api: "openai-completions",
        models: [
          {
            id: config.modelId!,
            name: config.modelId!,
            reasoning: false,
            input: ["text", "image"],
            contextWindow: config.contextWindow,
            maxTokens: config.maxTokens,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            compat: {
              supportsStore: false,
              supportsDeveloperRole: false,
              maxTokensField: "max_tokens",
            },
          },
        ],
      });
      await modelRuntime.setRuntimeApiKey("personal", runtimeApiKey);
    } catch (error) {
      await modelTrace?.close();
      throw error;
    }
  }

  const touchSession = (id: string) => sessionRepository.update((sessions) => ({
    sessions: sessions.map((session) => session.id === id ? { ...session, updatedAt: new Date().toISOString() } : session),
    result: undefined,
  }));
  const listSessionSnapshots = async () => Promise.all((await sessionRepository.read()).filter((session) => !session.deletion).map(async (session) => {
    let files: string[];
    try { files = (await readdir(sessionHistoryDir(layout, session.id))).filter((file) => file.endsWith(".jsonl")); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return session; throw error; }
    const candidates = await Promise.all(files.map(async (file) => ({ file, at: (await stat(join(sessionHistoryDir(layout, session.id), file))).mtimeMs })));
    const latest = candidates.sort((a, b) => b.at - a.at)[0];
    const piSessionId = latest?.file.replace(/\.jsonl$/, "").split("_").slice(1).join("_");
    return { ...session, ...(piSessionId ? { piSessionId } : {}) };
  }));
  const cancelRunApprovals = async (ownerSessionId: string, runId: string) => {
    for (const action of await actions.list()) {
      if (action.sessionId === ownerSessionId && action.runId === runId && action.status === "pending") await actions.cancel(action.id);
    }
  };
  const openAgentExecution = async (parameters: Pick<PiDeps, "sessionId" | "runId" | "userText" | "status" |
    "sessionManager" | "recordAgendaReceipt" | "recordBusinessReferences" | "selectScheduledOutput">) => {
    const execution = createPiExecution(await openPi({
      ...parameters, config, presentation, modelRuntime, layout, memory, actions, web, weather, browser,
      skills, workspaceCommits, subagents, mcp, database,
      jobs: { ...jobs, add: (prompt, daily, at) => conversationHub.withSession(parameters.sessionId, () => jobs.add(prompt, daily, at, parameters.sessionId)) },
      actionTimeoutMs: config.writable.actionTimeoutMs,
    }), parameters.sessionManager);
    return withModelTraceExecution(execution, {
      sessionId: parameters.sessionId,
      kind: "chat",
      ...(parameters.runId ? { extra: { runId: parameters.runId, ...(parameters.selectScheduledOutput ? { source: "job" } : {}) } } : {}),
    });
  };
  const conversationHub = createSessionHub(
    async (sessionId, initialPiSessionId) => {
      const { manager, history } = await createSessionHistory(layout, sessionId, supportsBusinessReference, presentation, initialPiSessionId);
      const messages = createMessageFeedbackSession({
        sessionId,
        piSessionId: () => history.piSessionId(),
        facts: history.messageFacts,
        repository: messageFeedbackRepository,
        onFeedbackChanged: async ({ sessionId: fbSessionId, fact, feedback }) => {
          if (fbSessionId !== "main" || fact.subagentId !== "sms" || !fact.notificationId || !information) return;
          const signal = await information.buildHabitSignal(fact.notificationId, feedback);
          if (signal) {
            await habits.recordSignal("sms", fact.notificationId, signal);
          }
        },
      });
      return createConversation(config, {
        sessionId,
        history,
        messages,
        beginStatus: (input) => workspaceEvents.beginRun(input),
        publishHistoryChange: (identity) => {
          workspaceEvents.conversationHistoryChanged(identity);
          void touchSession(identity.sessionId).catch(() => undefined);
        },
        cancelApprovals: cancelRunApprovals,
        subscribeApprovals: (ownerSessionId, runId, listener) => actions.subscribe(({ approval }) => {
          if (approval.sessionId === ownerSessionId && approval.runId === runId) {
            listener({ id: approval.id, pending: approval.status === "pending" });
          }
        }),
        openSession: async ({ runId, status, userText, recordAgendaReceipt, recordBusinessReferences }) => {
          await touchSession(sessionId);
          return openAgentExecution({
            sessionId, runId, userText, status, sessionManager: manager, recordAgendaReceipt,
            recordBusinessReferences: recordBusinessReferences && ((candidates) => {
              recordBusinessReferences(candidates.filter(({ kind }) => supportsBusinessReference(kind)));
            }),
          });
        },
      });
    },
    listSessionSnapshots,
  );
  const domainInstructions = (file: string) => ({
    read: () => readProfileFile(file, layout.workspaceDir),
    readResolved: () => readResolvedProfileFile(file, layout.workspaceDir),
    inspect: () => inspectProfileFile(file, layout.workspaceDir),
    write: async (text: string) => { await writeProfileFile(file, text, undefined, layout.workspaceDir); },
  });
  const smsInstructions = domainInstructions(layout.smsInstructionsFile);
  // 通用用户习惯定期归纳服务：接管 sms 的未消化反馈热缓冲与长期习惯沉淀。
  const habits = capabilities.habits.createService({
    repository: habitsRepository,
    domains: [
      {
        id: "sms",
        name: "短信助手",
        summary: "手机短信/外部信息的日常筛选、提醒与静默过滤偏好。",
        readInstructions: () => smsInstructions.readResolved(),
      },
    ],
    consolidateModel: createHabitConsolidationRunner({ config, layout, modelRuntime }),
    onChanged: (subagentId) => workspaceEvents.subagentChanged(subagentId, "habits"),
    observeWork: workspaceEvents.presence.observe,
  });
  const habitsScheduler = capabilities.habits.background(habits, {
    isEnabled: () => subagents?.isEnabled("habits") ?? true,
  });
  const informationDeps = {
    observeWork: workspaceEvents.presence.observe,
    retainMain: () => conversationHub.retainSession("main"),
    habits,
    onEnabledSync: (enabled: boolean) => subagents?.syncEnabled("sms", enabled),
    onChanged: (scope: "items" | "runs" | "preferences" | "settings") => workspaceEvents.subagentChanged("sms", scope),
    runModel: createInformationRunner({ config, layout, modelRuntime }),
  };
  // 短信 Subagent 指令存入工作区，行为习惯与热缓冲统一由 habits 模块托管。
  information = capabilities.information.createService({
    ...informationDeps,
    subagentId: "sms",
    instructions: smsInstructions,
    synthesizeBriefing: createInformationBriefingRunner({ config, layout, modelRuntime }),
    repository: informationRepository,
  });
  // 健康记录使用独立连接，通用模型 SQL 入口只能访问 main.sqlite。
  const healthDatabase = await openSqliteDatabase(layout.healthDatabaseFile).catch(async (error) => {
    await Promise.allSettled([mainDatabase.close()]);
    throw error;
  });
  const health = await capabilities.health.sqlite.createRepository(healthDatabase).then(
    (repository) => capabilities.health.createService(repository, workspaceEvents.healthChanged),
    async (error) => {
      await Promise.allSettled([mainDatabase.close(), healthDatabase.close()]);
      throw error;
    },
  );
  let databasesClosing = false;
  const database = createDatabaseService(createDatabaseToolStore(async () => {
    if (databasesClosing) throw new Error("Managed databases are closing");
    return mainDatabase;
  }));
  const closeDatabases = async () => {
    databasesClosing = true;
    return Promise.allSettled([mainDatabase.close(), healthDatabase.close()]);
  };
  const informationScheduler = capabilities.information.background(information, {
    isEnabled: () => subagents?.isEnabled("sms") ?? true,
  });
  subagents = createSubagentRegistry({
    settingsRepository: createSubagentSettingsRepository(layout),
    agents: createBuiltinSubagents({
      config,
      layout,
      modelRuntime,
      information: information!,
      onSmsEnabledChanged: async (enabled) => {
        const pause = information!.pause();
        await pause.stopped;
        try {
          const current = await informationRepository.getSettings();
          if (current.enabled !== enabled) {
            await informationRepository.saveSettings({ ...current, enabled });
          }
        } finally {
          pause.resume();
        }
        workspaceEvents.subagentChanged("sms", "settings");
      },
      browser,
      agenda,
      health,
      mcp,
    }),
    mcp,
  });

  // 先完整读取/校验并恢复各域，再启动任何执行源。初始化失败不会遗留 interval。
  try {
    await Promise.all([memory.list(), identity.get(), actions.list(), dreamRepository.reconcileOnStart(), habitsRepository.validateAll(), messageFeedbackRepository.validateAll(), informationRepository.validateAll(), informationRepository.reconcileOnStart()]);
    const hasSubagentSettings = await stat(layout.subagentSettingsFile).then(() => true, () => false);
    if (!hasSubagentSettings && (await informationRepository.getSettings()).enabled) {
      await subagents.syncEnabled("sms", true);
    }
    await actions.cancelPending();
    workspaceEvents.seedApprovals(await actions.list());
  } catch (error) {
    await Promise.allSettled([habits.close(), information?.close(), conversationHub.closeAll(), browser?.close(), modelTrace?.close()]);
    await closeDatabases();
    throw error;
  }
  try {
    await conversationHub.forSession("main");
  } catch (error) {
    await Promise.allSettled([habits.close(), information?.close(), conversationHub.closeAll(), browser?.close(), modelTrace?.close()]);
    await closeDatabases();
    throw error;
  }
  const scheduledRuns = createScheduledRuns(scheduledRunRepository, {
    capacity: () => MAX_CURRENT_RUNS - workspaceEvents.current().length,
    bind: async (run, start) => {
      if (conversationHub.isDeleting(run.sessionId)) return false;
      return await conversationHub.withExistingSession(run.sessionId, async (target) => {
        const piSessionId = target.piSessionId();
        // pi 还未写聊天正文时，目录也要记住历史身份，便于重启继续投递。
        await sessionRepository.update((records) => {
          const current = records.find(({ id }) => id === run.sessionId);
          return current?.piSessionId === piSessionId ? { result: undefined } : {
            sessions: records.map((record) => record === current ? { ...record, piSessionId } : record),
            result: undefined,
          };
        });
        return start(piSessionId);
      }) ?? false;
    },
    begin: (run) => workspaceEvents.beginRun({
      sessionId: run.sessionId, runId: run.runId, source: "job", jobId: run.jobId, title: run.prompt,
    }),
    open: (run, status, selectScheduledOutput) => openAgentExecution({
      sessionId: run.sessionId, runId: run.runId, userText: run.prompt, status,
      sessionManager: SessionManager.inMemory(layout.workspaceDir, { id: run.runId }), selectScheduledOutput,
    }),
    deliver: async (run, channel, signal) => {
      if (conversationHub.isDeleting(run.sessionId)) return;
      if (channel === "message") {
        const retained = await conversationHub.retainSession(run.sessionId);
        if (!retained) return;
        try {
          const target = retained.conversation;
          if (target.piSessionId() === run.piSessionId && run.output.message) {
            await target.writeScheduledResult(run.output.message, run.runId, { signal });
          }
        } finally {
          retained.release();
        }
      } else {
        await conversationHub.withExistingSession(run.sessionId, async (target) => {
          signal.throwIfAborted();
          if (!run.piSessionId || target.piSessionId() !== run.piSessionId || !run.output.notification || !run.endedAt) return;
          await notifications.publish({
            kind: "job_finished", strategy: "when_away", sourceId: run.runId, occurredAt: run.endedAt,
            ...run.output.notification, target: { kind: "run", sessionId: run.sessionId, piSessionId: run.piSessionId, runId: run.runId },
          });
        });
      }
    },
    cancelApprovals: cancelRunApprovals,
    onChanged: workspaceEvents.schedulesChanged,
  });
  const scheduler = capabilities.jobs.background(config, async () => {
    const count = await jobs.dispatchDue(new Date(), scheduledRunRepository.accept, (sessionId, jobId) =>
      conversationHub.isDeleting(sessionId) || sessions.isResetting(sessionId) || sessions.isScheduleBlocked(jobId));
    if (count) scheduledRuns.kick();
  });
  let closed = false;
  let approvalExpiry: Promise<unknown> | undefined;
  const approvalTimer = setInterval(() => {
    if (!closed && !approvalExpiry) {
      approvalExpiry = actions.expirePending().catch(() => undefined).finally(() => { approvalExpiry = undefined; });
    }
  }, 1_000);
  approvalTimer.unref();
  let closing: Promise<void> | undefined;
  const requests = new Set<Promise<void>>();
  const lifecycle = {
    isClosing: () => closed,
    enter: () => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      requests.add(pending);
      return () => { requests.delete(pending); release(); };
    },
  };
  const dream = capabilities.dream.createService({
    observeWork: workspaceEvents.presence.observe,
    waitingChanged: (sessionId, waiting) => workspaceEvents.presence.set(sessionId, "dream-pending", waiting ? { state: "waiting", label: "记忆整理有待确认建议，请查看 Dream" } : null),
    repository: dreamRepository,
    notes: {
      readUser: () => readProfileFile(layout.userFile, layout.workspaceDir),
      readResolvedUser: () => readResolvedProfileFile(layout.userFile, layout.workspaceDir),
      writeUserIfUnchanged: (content, expected) => identity.writeIfUnchanged("user", content, expected),
      readSoul: () => readProfileFile(layout.soulFile, layout.workspaceDir),
      readResolvedSoul: () => readResolvedProfileFile(layout.soulFile, layout.workspaceDir),
      writeSoulIfUnchanged: (content, expected) => identity.writeIfUnchanged("soul", content, expected),
      readInstructions: () => readAssistantInstructions(layout.assistantInstructionsFile, layout.workspaceDir),
      readResolvedInstructions: () => readResolvedProfileFile(layout.assistantInstructionsFile, layout.workspaceDir),
      writeInstructionsIfUnchanged: (content, expected) =>
        writeAssistantInstructions(layout.assistantInstructionsFile, content, expected, layout.workspaceDir),
    },
    memory,
    conversations: {
      listSessionIds: async () => (await conversationHub.sessions()).map((item) => item.id),
      sessionExists: async (sessionId) =>
        sessionId === "main" || (await conversationHub.findSession(sessionId)) !== undefined,
      isSessionBusy: async (sessionId) =>
        (await conversationHub.findSession(sessionId))?.isRunning() ?? false,
      readTranscript: (sessionId) => readDreamTranscript(layout, sessionId),
    },
    propose: createDreamProposer({ config, layout, modelRuntime }),
  });
  const dreamScheduler = capabilities.dream.background(dream, {
    isEnabled: () => subagents?.isEnabled("dream") ?? true,
  });
  const backgrounds = Object.values({
    jobs: scheduler,
    dream: dreamScheduler,
    habits: habitsScheduler,
    information: informationScheduler,
    agenda: capabilities.agenda.background(agenda),
  } satisfies CapabilityBackgrounds);
  const companions = capabilities.companions.createService(createCompanionStore(layout));
  const workspaceFiles = createWorkspaceFileService(createWorkspaceFileStore(layout, workspaceCommits));
  const sessions = createSessionService({ repository: sessionRepository, storage: sessionStorage, hub: conversationHub,
    jobs, actions, feedback: messageFeedbackRepository, pauseMain: () => information!.pause(),
    forgetPresence: workspaceEvents.presence.forget, publishHistoryChange: workspaceEvents.conversationHistoryChanged,
    isJobRunning: scheduledRuns.isRunningFor, discardScheduledRuns: scheduledRuns.discardSession });
  // 读取器不依赖记录开关：关闭新记录后，既有诊断仍可读取；缺目录为空集。
  const traces = createModelTraceReader(layout.tracesDir);
  const androidUpdates = createAndroidReleaseMirror(layout.androidUpdatesDir);
  const services = {
    agenda, browser, companions, dream, habits, health, identity, information, jobs, memory, weather, web,
  } satisfies CapabilityServices;
  const dependencies = { ...services, androidUpdates, traces, config, layout, auth, actions, notifications, conversationHub, scheduler, scheduledRuns, presentation, lifecycle, skills, workspaceEvents, workspaceFiles, workspaceCommits, dreamScheduler, habitsScheduler, informationScheduler, subagents, mcp, database, sessions, messageFeedbackRepository };
  const close = () => {
    if (closing) return closing;
    // 同步关门，所有执行源停止派发；并发取消会话，最后等待结果/HTTP 写入收尾。
    closed = true;
    databasesClosing = true;
    clearInterval(approvalTimer);
    // 全局通知没有执行取消语义；先结束长连接，避免 HTTP server 等待它们而无法退出。
    workspaceEvents.close();
    const stopped = [androidUpdates.close(), notifications.close(), scheduledRuns.close(), ...backgrounds.map((background) => background.close()), information?.close() ?? Promise.resolve(), conversationHub.closeAll(), mcp.close()];
    closing = (async () => {
      const results = await Promise.allSettled(stopped);
      await Promise.all([...requests]);
      await approvalExpiry;
      // 全部写方与在途请求收尾后再关库。
      results.push(...await closeDatabases());
      await browser?.close();
      await recency.flush();
      // 执行源收尾后再关记录代理：取消产生的 abort/断流 trace 先完成旁路写入。
      await modelTrace?.close();
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    })();
    return closing;
  };
  try {
    await sessions.recoverDeletions();
    await dream.describeAll();
    await mcp.start();
    const app = await createHttpApp(dependencies);
    notifications.start();
    await scheduledRuns.start();
    for (const background of backgrounds) background.start();
    return { ...dependencies, app, close };
  } catch (error) {
    await close();
    throw error;
  }
};
