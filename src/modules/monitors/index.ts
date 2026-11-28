import { createMonitorService } from "./domain/monitor-service.js";
import { createMonitorsRoutes } from "./http/monitors.js";
import { createMonitorScheduler } from "./domain/monitor-scheduler.js";
import { monitorsEndpoints } from "./http/endpoints.js";
import { monitorAgent, monitorTool } from "./agent/monitor.js";
import type { Capability } from "../contract.js";

export { createMonitorRepository } from "./storage/monitor-repository.js";

export const capability = {
  id: "monitors",
  createService: createMonitorService,
  http: {
    endpoints: monitorsEndpoints,
    routes: (dependencies) => [{ prefix: "/", app: createMonitorsRoutes(dependencies) }],
  },
  tools: {
    names: monitorAgent.tools,
    order: 70,
    create: ({ monitors, isSubagent, sessionId }) => !isSubagent && monitors ? [monitorTool(monitors, sessionId)] : [],
    promptPath: monitorAgent.promptPath,
    skill: { name: monitorAgent.skill, directory: `modules/monitors/agent/skills/${monitorAgent.skill}` },
  },
  background: createMonitorScheduler,
} as const satisfies Capability;
