import type { SessionStatus } from "../../conversation/domain/session-status.js";
import type { ScheduledDispatch, ScheduledJobOutcome } from "../../shared/scheduled-execution.js";

export type ScheduledOutput = {
  message?: string;
  notification?: { title: string; body?: string };
};

export type ScheduledRun = ScheduledDispatch & ScheduledJobOutcome & {
  piSessionId: string | null;
  snapshot: SessionStatus | null;
  result: string | null;
  output: ScheduledOutput;
};

export type ScheduledRunRepository = {
  accept: (dispatch: ScheduledDispatch) => void;
  get: (runId: string) => ScheduledRun | undefined;
  hasInFlight: (sessionId: string) => boolean;
  latestForJob: (jobId: string) => ScheduledRun | undefined;
  list: (sessionId: string, piSessionId: string) => ScheduledRun[];
  queued: (limit: number) => ScheduledRun[];
  pendingOutput: (channel: keyof ScheduledOutput, limit: number, exclude: ReadonlySet<string>) => ScheduledRun[];
  start: (runId: string, piSessionId: string, at: string) => Promise<boolean>;
  finish: (runId: string, snapshot: SessionStatus, result: string | null, output: ScheduledOutput) => Promise<boolean>;
  settleOutput: (runId: string, channel: keyof ScheduledOutput) => Promise<void>;
  cancelQueued: (runId: string) => Promise<boolean>;
  discardSession: (sessionId: string) => Promise<void>;
  recover: (at: string) => Promise<void>;
};
