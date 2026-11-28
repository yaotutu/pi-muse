import { createBrowserService } from "./domain/browser-service.js";
import { createBrowserRoutes } from "./http/browser.js";
import { createBrowserSubagent } from "./agent/subagent.js";
import { browserEndpoints } from "./http/endpoints.js";
import { browserAgent, createBrowserTools } from "./agent/browser.js";
import type { Capability } from "../contract.js";

export { attachUpgradeHandler, createBrowserUpgradeHandler } from "./http/browser-websocket.js";
export type { BrowserSubagentDeps } from "./agent/subagent.js";
export { createPlaywrightBrowserDriver } from "./driver/playwright-driver.js";
export { createBrowserDownloadStore } from "./driver/download-store.js";

export const capability = {
  id: "browser",
  optional: true,
  createService: createBrowserService,
  http: {
    endpoints: browserEndpoints,
    routes: (dependencies) => [{ prefix: "/", app: createBrowserRoutes(dependencies.browser) }],
  },
  tools: {
    names: browserAgent.tools,
    order: 130,
    create: ({ browser }) => browser ? createBrowserTools(browser) : [],
    promptPath: browserAgent.promptPath,
    skill: { name: browserAgent.skill, directory: `modules/browser/agent/skills/${browserAgent.skill}` },
  },
  subagent: createBrowserSubagent,
} as const satisfies Capability;
