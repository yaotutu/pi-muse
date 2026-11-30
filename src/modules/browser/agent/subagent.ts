import type { SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import { builtinSection, runStatelessChatSubagent, type ChatSubagentDeps } from "../../../agent/subagents/chat.js";
import { loadPrompt } from "../../../agent/prompts/loader.js";
import { currentTimeTool } from "../../../agent/tools/current-time.js";
import { createFileTools } from "../../../workspace/agent/files.js";
import type { BrowserService } from "../domain/browser-service.js";
import { browserAgent, createBrowserTools } from "./browser.js";

export type BrowserSubagentDeps = ChatSubagentDeps & { browser?: BrowserService };

export const createBrowserSubagent = (deps: BrowserSubagentDeps): SubagentRegistration => ({
  id: "browser",
  name: "浏览器助手",
  description: "在独立内存上下文中操作共享真实 GUI Chrome 浏览器执行多步网页浏览、交互与信息提取，遇登录或验证码发起人工接管。",
  routingHint:
    "Route multi-step real browser interaction, login/CAPTCHA handoff, or complex webpage extraction to `browser` so large page snapshots stay isolated from main conversation history.",
  triggers: ["chat"],
  defaultEnabled: true,
  isAvailable: () => Boolean(deps.browser),
  executionPolicy: { stateless: true, parallelAllowed: false },
  prompts: () => [
    builtinSection("chat", "浏览器操作提示词", "chat", "modules/browser/agent/prompts/subagent.md"),
    builtinSection("browser-skill", "内置浏览器技能", "chat", browserAgent.skillPath),
  ],
  tools: [
    { name: browserAgent.tools[0], description: "操作共享真实 GUI Chrome（导航、快照、截图、批量交互、等待、人工接管）", triggers: ["chat"] },
    { name: "currentTime", description: "读取服务端当前时间与时区", triggers: ["chat"] },
    { name: "read", description: "只读查看工作区内的文本文件", triggers: ["chat"] },
    { name: "grep", description: "只读搜索工作区内的文本内容", triggers: ["chat"] },
  ],
  skills: [],
  mcp: [],
  runChatTask: async (task, ctx) => {
    if (!deps.browser) {
      return { agent: "browser", task, output: "Browser service is unavailable", isError: true };
    }
    const readOnlyWorkspaceTools = createFileTools(deps.layout.workspaceDir, {
      boundaryDir: deps.layout.workspaceDir,
    }).filter((tool) => tool.name === "read" || tool.name === "grep");
    return runStatelessChatSubagent(deps, {
      id: "browser",
      systemPrompt: [loadPrompt("modules/browser/agent/prompts/subagent.md"), loadPrompt(browserAgent.skillPath)].join("\n\n"),
      tools: [...createBrowserTools(deps.browser), currentTimeTool, ...readOnlyWorkspaceTools],
      task,
      ctx,
    });
  },
});
