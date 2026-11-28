import {
  SUBAGENT_ID_PATTERN,
  type SubagentChatDescriptor,
  type SubagentChatRunContext,
  type SubagentChatRunResult,
  type SubagentDetail,
  type SubagentEditability,
  type SubagentMcpPort,
  type SubagentMcpSelection,
  type SubagentRegistration,
  type SubagentSettingsRepository,
  type SubagentSummary,
} from "./types.js";

export type SubagentErrorCode = "INVALID_INPUT" | "NOT_FOUND" | "UNAVAILABLE";

export class SubagentError extends Error {
  readonly code: SubagentErrorCode;

  constructor(code: SubagentErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "SubagentError";
  }
}

export type CreateSubagentRegistryOptions = {
  agents: readonly SubagentRegistration[];
  mcp?: SubagentMcpPort;
  settingsRepository?: SubagentSettingsRepository;
};

const buildEditability = (
  agent: SubagentRegistration,
  hasMcpPort: boolean,
  available: boolean,
): SubagentEditability => ({
  enabled: available ? "editable" : "readonly",
  systemPrompts: "readonly",
  userInstructions: agent.userInstructions ? "editable" : "none",
  tools: "readonly",
  skills: "readonly",
  mcp: hasMcpPort && agent.mcpBinding !== false && agent.triggers.includes("chat") ? "editable" : "readonly",
});

/**
 * 统一 Subagent 注册中心：
 * - 所有专职 Subagent 提前静态声明自身提示词、工具、技能与 MCP（预留）；
 * - 对外提供只读能力检视（前端 /api/subagents）与主聊天统一路由；
 * - 所有执行均为纯函数语义（无跨次聊天上下文），仅在单次执行周期内持有独立内存会话。
 */
export const createSubagentRegistry = (options: CreateSubagentRegistryOptions) => {
  const byId = new Map<string, SubagentRegistration>();
  for (const agent of options.agents) {
    if (!SUBAGENT_ID_PATTERN.test(agent.id)) {
      throw new SubagentError("INVALID_INPUT", `Invalid subagent ID: ${agent.id}`);
    }
    if (byId.has(agent.id)) {
      throw new SubagentError("INVALID_INPUT", `Duplicate subagent ID: ${agent.id}`);
    }
    if (agent.triggers.includes("chat") && !agent.runChatTask) {
      throw new SubagentError("INVALID_INPUT", `Chat-enabled subagent ${agent.id} must provide runChatTask`);
    }
    byId.set(agent.id, agent);
  }
  const ordered = [...byId.values()];

  const mcp = options.mcp;
  const settingsRepo: SubagentSettingsRepository = options.settingsRepository ?? {
    load: async () => ({}),
    save: async () => {},
  };
  let overrides: Record<string, boolean> = {};
  let loadPromise: Promise<void> | null = null;
  let queue: Promise<void> = Promise.resolve();

  const runExclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.then(() => undefined, () => undefined);
    return next;
  };

  const ensureLoaded = (): Promise<void> => {
    if (!loadPromise) {
      loadPromise = settingsRepo.load().then(
        (loadedOverrides) => {
          overrides = { ...loadedOverrides };
        },
        (error) => {
          loadPromise = null;
          throw error;
        },
      );
    }
    return loadPromise;
  };

  const isAvailable = async (agent: SubagentRegistration): Promise<boolean> =>
    agent.isAvailable ? Boolean(await agent.isAvailable()) : true;

  const isAgentEnabled = async (agent: SubagentRegistration): Promise<boolean> => {
    if (!(await isAvailable(agent))) return false;
    await ensureLoaded();
    if (Object.hasOwn(overrides, agent.id)) return Boolean(overrides[agent.id]);
    return agent.defaultEnabled ?? true;
  };

  const requireAgent = (rawId: string): SubagentRegistration => {
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (!SUBAGENT_ID_PATTERN.test(id)) {
      throw new SubagentError("INVALID_INPUT", "Invalid subagent ID");
    }
    const agent = byId.get(id);
    if (!agent) {
      throw new SubagentError("NOT_FOUND", `Unknown subagent: ${id}`);
    }
    return agent;
  };

  const toSummary = async (agent: SubagentRegistration): Promise<SubagentSummary> => {
    const available = await isAvailable(agent);
    const enabled = await isAgentEnabled(agent);
    const mcpSelection = mcp && agent.mcpBinding !== false && agent.triggers.includes("chat")
      ? await mcp.describeSubagentSelection(agent.id)
      : null;
    const boundMcp = mcpSelection
      ? mcpSelection.servers
          .filter((server) => server.enabled)
          .map((server) => ({
            name: server.name,
            ...(server.description ? { description: server.description } : {}),
            transport: server.transport,
          }))
      : agent.mcp.map((server) => ({ ...server }));
    return {
      id: agent.id,
      name: agent.name,
      description: agent.description,
      routingHint: agent.routingHint?.trim() || null,
      triggers: [...agent.triggers],
      enabled,
      executionPolicy: { ...agent.executionPolicy },
      hasUserInstructions: Boolean(agent.userInstructions),
      capabilities: {
        tools: agent.tools.map((tool) => ({ ...tool, triggers: [...tool.triggers] })),
        skills: agent.skills.map((skill) => ({ ...skill })),
        mcp: boundMcp,
      },
      editability: buildEditability(agent, Boolean(mcp), available),
    };
  };

  const list = async (): Promise<{ subagents: SubagentSummary[] }> => ({
    subagents: await Promise.all(ordered.map((agent) => toSummary(agent))),
  });

  const getDetail = async (id: string): Promise<SubagentDetail> => {
    const agent = requireAgent(id);
    const [summary, prompts, instructions] = await Promise.all([
      toSummary(agent),
      Promise.resolve(agent.prompts()),
      agent.userInstructions ? agent.userInstructions.read() : Promise.resolve(undefined),
    ]);
    return {
      ...summary,
      prompts: prompts.map((section) => ({ ...section })),
      userInstructions:
        agent.userInstructions && instructions
          ? {
              path: agent.userInstructions.path,
              ...instructions,
            }
          : null,
    };
  };

  const listChatDescriptors = async (): Promise<SubagentChatDescriptor[]> => {
    const descriptors: SubagentChatDescriptor[] = [];
    for (const agent of ordered) {
      if (!agent.triggers.includes("chat")) continue;
      if (!(await isAgentEnabled(agent))) continue;
      descriptors.push({
        id: agent.id,
        name: agent.name,
        description: agent.description,
        ...(agent.routingHint?.trim() ? { routingHint: agent.routingHint.trim() } : {}),
        parallelAllowed: agent.executionPolicy.parallelAllowed,
      });
    }
    return descriptors;
  };

  const runChatTask = async (
    id: string,
    task: string,
    ctx: SubagentChatRunContext,
  ): Promise<SubagentChatRunResult> => {
    const agent = requireAgent(id);
    if (!agent.triggers.includes("chat") || !agent.runChatTask) {
      throw new SubagentError("UNAVAILABLE", `Subagent ${agent.id} cannot be invoked from chat`);
    }
    if (!(await isAgentEnabled(agent))) {
      throw new SubagentError("UNAVAILABLE", `Subagent ${agent.id} is currently disabled`);
    }
    return agent.runChatTask(task, ctx);
  };

  const isEnabled = async (id: string): Promise<boolean> => {
    const agent = requireAgent(id);
    return isAgentEnabled(agent);
  };

  const setEnabled = (id: string, enabled: boolean): Promise<SubagentDetail> =>
    runExclusive(async () => {
      const agent = requireAgent(id);
      if (typeof enabled !== "boolean") {
        throw new SubagentError("INVALID_INPUT", "enabled must be a boolean");
      }
      if (enabled && !(await isAvailable(agent))) {
        throw new SubagentError("UNAVAILABLE", `Subagent ${agent.id} is currently unavailable`);
      }
      await ensureLoaded();
      const next = { ...overrides, [agent.id]: enabled };
      await settingsRepo.save(next);
      overrides = next;
      await agent.onEnabledChanged?.(enabled);
      return getDetail(agent.id);
    });

  const syncEnabled = (id: string, enabled: boolean): Promise<void> =>
    runExclusive(async () => {
      const agent = requireAgent(id);
      await ensureLoaded();
      if (overrides[agent.id] === enabled) return;
      const next = { ...overrides, [agent.id]: enabled };
      await settingsRepo.save(next);
      overrides = next;
    });

  const getMcpSelection = async (id: string): Promise<SubagentMcpSelection> => {
    const agent = requireAgent(id);
    if (!mcp || agent.mcpBinding === false) {
      return { subagentId: agent.id, editable: false, servers: [], enabledServers: [] };
    }
    const selection = await mcp.describeSubagentSelection(agent.id);
    return {
      ...selection,
      editable: agent.triggers.includes("chat"),
    };
  };

  const updateMcpSelection = async (id: string, servers: readonly string[]): Promise<SubagentMcpSelection> => {
    const agent = requireAgent(id);
    if (!mcp || agent.mcpBinding === false || !agent.triggers.includes("chat")) {
      throw new SubagentError("INVALID_INPUT", `Subagent ${agent.id} does not support MCP binding`);
    }
    const selection = await mcp.updateSubagentServers(agent.id, servers);
    return {
      ...selection,
      editable: true,
    };
  };

  return {
    list,
    getDetail,
    isEnabled,
    setEnabled,
    syncEnabled,
    getMcpSelection,
    updateMcpSelection,
    listChatDescriptors,
    runChatTask,
  };
};

export type SubagentRegistry = ReturnType<typeof createSubagentRegistry>;
