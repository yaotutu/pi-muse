import { createMemoryService } from "./domain/memory-service.js";
import { createMemoriesRoutes } from "./http/memories.js";
import { memoriesEndpoints } from "./http/endpoints.js";
import { memoryAgent, memoryTool, memorySearchTool } from "./agent/memory.js";
import type { Capability } from "../contract.js";

export { createMemoryRepository } from "./storage/memory-repository.js";

export const capability = {
  id: "memory",
  createService: createMemoryService,
  http: {
    endpoints: memoriesEndpoints,
    routes: (dependencies) => [{ prefix: "/", app: createMemoriesRoutes(dependencies) }],
  },
  tools: {
    names: memoryAgent.tools,
    order: 40,
    create: ({ memory }) => [memoryTool(memory), memorySearchTool(memory)],
    promptPath: memoryAgent.promptPath,
    skill: { name: memoryAgent.skill, directory: `modules/memory/agent/skills/${memoryAgent.skill}` },
  },
} as const satisfies Capability;
