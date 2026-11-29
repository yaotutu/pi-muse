import { capabilityList } from "../../modules/catalog.js";
import { sessionsEndpoints, conversationHistoryEndpoints, messageFeedbackEndpoints, conversationRunEndpoints, runStatusEndpoints } from "../../conversation/http/endpoints.js";
import { assistantInstructionsEndpoints } from "../../agent/instructions/http/endpoints.js";
import { assistantSkillsEndpoints } from "../../agent/skills/http/endpoints.js";
import { assistantMcpEndpoints, mcpEndpoints } from "../../agent/mcp/http/endpoints.js";
import { tracesEndpoints } from "../../agent/traces/http/endpoints.js";
import { androidUpdateEndpoints } from "../../releases/http/endpoints.js";
import { healthEndpoints } from "./health-endpoints.js";
import { authEndpoints } from "../auth/endpoints.js";
import { subagentsEndpoints } from "../../agent/subagents/http/endpoints.js";
import { workspaceFilesEndpoints, profileEndpoints, eventsEndpoints } from "../../workspace/http/endpoints.js";
import { approvalsEndpoints } from "../../approvals/http/endpoints.js";
import { notificationEndpoints } from "../../notifications/http/endpoints.js";
import type { EndpointSpec } from "./endpoint-spec.js";

/** 汇总公共端点和已登记能力的端点契约。 */
export const endpoints: EndpointSpec[] = [
  ...sessionsEndpoints,
  ...assistantInstructionsEndpoints,
  ...assistantSkillsEndpoints,
  ...assistantMcpEndpoints,
  ...tracesEndpoints,
  ...androidUpdateEndpoints,
  ...healthEndpoints,
  ...authEndpoints,
  ...conversationHistoryEndpoints,
  ...messageFeedbackEndpoints,
  ...subagentsEndpoints,
  ...conversationRunEndpoints,
  ...workspaceFilesEndpoints,
  ...profileEndpoints,
  ...approvalsEndpoints,
  ...notificationEndpoints,
  ...runStatusEndpoints,
  ...eventsEndpoints,
  ...mcpEndpoints,
  ...capabilityList.flatMap(({ http }) => http?.endpoints ?? []),
];
