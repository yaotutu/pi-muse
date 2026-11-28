import { createWebService } from "./domain/web-service.js";
import { webAgent, createWebTools } from "./agent/web.js";
import type { Capability } from "../contract.js";

export { createHttpWebTransport, safePublicGet } from "./provider/http-transport.js";

export const capability = {
  id: "web",
  optional: true,
  createService: createWebService,
  tools: {
    names: webAgent.tools,
    order: 110,
    create: ({ web }) => web ? createWebTools(web) : [],
    promptPath: webAgent.promptPath,
    skill: { name: webAgent.skill, directory: `modules/web/agent/skills/${webAgent.skill}` },
  },
} as const satisfies Capability;
