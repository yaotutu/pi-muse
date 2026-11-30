import type { CompanionService } from "../modules/companions/domain/service.js";
import type { Config } from "../config/load-config.js";
import type { SessionHub } from "../conversation/domain/conversation-hub.js";
import type { MessageFeedbackRepository } from "../conversation/messages/types.js";
import type { JobService } from "../modules/jobs/domain/job-service.js";
import type { MemoryService } from "../modules/memory/domain/memory-service.js";
import type { IdentityService } from "../modules/identity/domain/identity-service.js";
import type { DataLayout } from "../storage/data-layout.js";
import type { Scheduler } from "../modules/jobs/domain/scheduler.js";
import type { ScheduledRuns } from "../executions/domain/scheduled-runs.js";
import type { HealthService } from "../modules/health/domain/service.js";
import type { AgendaService } from "../modules/agenda/domain/service.js";
import type { ActionService } from "../approvals/domain/action-service.js";
import type { NotificationService } from "../notifications/domain/notification-service.js";
import type { SkillsService } from "../agent/skills/domain/service.js";
import type { createAuth } from "../http/auth/token-service.js";
import type { ToolPresentation } from "../conversation/ag-ui/tool-presentation.js";
import type { WorkspaceEvents } from "../workspace/domain/workspace-events.js";
import type { WorkspaceFileService } from "../workspace/domain/files-service.js";
import type { WorkspaceCommitQueue } from "../workspace/storage/file-commit-queue.js";
import type { DreamService } from "../modules/dream/domain/service.js";
import type { DreamScheduler } from "../modules/dream/domain/scheduler.js";
import type { HabitsService } from "../modules/habits/domain/service.js";
import type { HabitsScheduler } from "../modules/habits/domain/scheduler.js";
import type { InformationService } from "../modules/information/domain/service.js";
import type { InformationScheduler } from "../modules/information/domain/scheduler.js";
import type { BrowserService } from "../modules/browser/domain/browser-service.js";
import type { SubagentRegistry } from "../agent/subagents/domain/registry.js";
import type { DatabaseService } from "../agent/tools/database/domain/database-service.js";
import type { McpService } from "../agent/mcp/domain/types.js";

type Auth = Awaited<ReturnType<typeof createAuth>>;

export type ServiceContainer = {
  companions: CompanionService;
  sessions: import("../conversation/sessions/service.js").SessionService;
  lifecycle?: { isClosing: () => boolean; enter: () => () => void };
  config: Config;
  layout: DataLayout;
  auth: Auth;
  memory: MemoryService;
  identity: IdentityService;
  jobs: JobService;
  conversationHub: SessionHub;
  scheduler: Scheduler;
  scheduledRuns: ScheduledRuns;
  agenda: AgendaService;
  health: HealthService;
  actions: ActionService;
  notifications: NotificationService;
  skills: SkillsService;
  presentation: ToolPresentation;
  workspaceEvents: WorkspaceEvents;
  workspaceFiles: WorkspaceFileService;
  workspaceCommits: WorkspaceCommitQueue;
  traces: import("../agent/traces/reader.js").ModelTraceReader;
  dream: DreamService;
  dreamScheduler: DreamScheduler;
  habits: HabitsService;
  habitsScheduler: HabitsScheduler;
  information: InformationService;
  informationScheduler: InformationScheduler;
  subagents: SubagentRegistry;
  mcp: McpService;
  database: DatabaseService;
  browser?: BrowserService;
  androidUpdates: import("../releases/android-release-mirror.js").AndroidReleaseMirror;
  messageFeedbackRepository: MessageFeedbackRepository;
};

export type HttpDependencies = Pick<
  ServiceContainer,
  "androidUpdates" | "companions" | "lifecycle" | "config" | "layout" | "auth" | "memory" | "identity" | "jobs" | "agenda" | "health" | "actions" | "conversationHub" | "presentation" | "scheduler" | "scheduledRuns" | "skills" | "workspaceEvents" | "workspaceFiles" | "traces" | "dream" | "habits" | "information" | "subagents" | "mcp" | "sessions" | "browser" | "messageFeedbackRepository" | "notifications"
>;
