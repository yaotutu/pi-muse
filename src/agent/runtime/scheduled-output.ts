import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { ScheduledOutput } from "../../executions/domain/scheduled-types.js";

export const SCHEDULED_OUTPUT_INSTRUCTIONS = `
## Scheduled task output
This is an independent scheduled execution. Follow the saved task instructions and use tools as needed. Your ordinary final reply stays in the execution record. Write to the owning conversation or request a user notification only when the task calls for it. Use report_scheduled_result at the end to select either output, both, or neither. For a quiet run leave both fields unset, or skip the tool. A notification links to this execution record even when there is no conversation message. No output is published if the execution fails or is stopped.
`;

export const createScheduledOutputTool = (select: (output: ScheduledOutput) => void) => defineTool({
  name: "report_scheduled_result",
  label: "提交定时执行结果",
  description: "Select optional delivery for this execution after completing the task. Omit absent outputs. A later call replaces the previous selection. Delivery occurs once the execution succeeds.",
  parameters: Type.Object({
    message: Type.Optional(Type.String({ minLength: 1, maxLength: 12_000, description: "Text to write to the owning conversation." })),
    notification: Type.Optional(Type.Object({
      title: Type.String({ minLength: 1, maxLength: 200 }),
      body: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })),
    }, { additionalProperties: false, description: "Request an active user notification about this execution." })),
  }, { additionalProperties: false }),
  execute: async (_id, values) => {
    const message = values.message?.trim();
    const title = values.notification?.title.trim();
    const body = values.notification?.body?.trim();
    if (values.notification && !title) throw new Error("A notification title is required");
    select({
      ...(message ? { message } : {}),
      ...(title ? { notification: { title, ...(body ? { body } : {}) } } : {}),
    });
    return { content: [{ type: "text", text: "Output selection recorded for this execution." }], details: {} };
  },
});
