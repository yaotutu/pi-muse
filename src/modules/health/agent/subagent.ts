import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { z } from "zod";
import { loadPrompt } from "../../../agent/prompts/loader.js";
import { builtinSection, runStatelessChatSubagent } from "../../../agent/subagents/chat.js";
import type { SubagentChatRunContext, SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import type { SubagentRuntimeDeps } from "../../../agent/subagents/runner.js";
import { currentTimeTool } from "../../../agent/tools/current-time.js";
import { recordCreateSchema, recordPatchSchema, recordListQuery, recordId, profilePatchSchema } from "../http/health-contract.js";
import type { HealthRecord } from "../domain/types.js";
import { InvalidRecordDetails, type HealthService } from "../domain/service.js";

export type HealthSubagentDeps = SubagentRuntimeDeps & { health: HealthService };
const promptPath = "modules/health/agent/prompts/subagent.md";
const tool = <S extends z.ZodType>(name: string, description: string, schema: S, run: (input: z.output<S>) => unknown) => {
  const { $schema: _, ...parameters } = z.toJSONSchema(schema, { target: "draft-7", io: "input" });
  return defineTool({
    name, label: description, description, parameters: Type.Unsafe<z.input<S>>(parameters),
    execute: async (_id, input, signal) => {
      signal?.throwIfAborted();
      const parsed = schema.safeParse(input);
      if (!parsed.success) return { content: [{ type: "text", text: "Invalid health request" }], details: undefined, isError: true };
      try {
        const result = await run(parsed.data);
        return { content: [{ type: "text", text: JSON.stringify(result ?? null) }], details: undefined };
      } catch (error) {
        if (!(error instanceof InvalidRecordDetails)) throw error;
        return { content: [{ type: "text", text: "Details or related record do not match the record kind" }], details: undefined, isError: true };
      }
    },
  });
};

const createTools = (health: HealthService, ctx?: SubagentChatRunContext) => {
  const reference = (records: HealthRecord[]) => {
    // 标题可重复；使用可显示的时间和 ID 后缀生成稳定、可定位的聊天标签。
    const results = records.map((record) => ({ ...record, label: `${record.title}（${record.occurredAt}，${record.id.slice(0, 8)}）` }));
    ctx?.recordBusinessReferences?.(results.map(({ id, title, label }) => ({ kind: "health_record", id, title, label })));
    return results;
  };
  const one = (record: HealthRecord | undefined) => record ? reference([record])[0] : null;
  return [
    currentTimeTool,
    tool("health_get_profile", "Read the health profile", z.strictObject({}), () => health.getProfile()),
    tool("health_update_profile", "Update health profile fields explicitly requested by the user; null clears", profilePatchSchema, (input) => health.updateProfile(input)),
    tool("health_list_records", "Find up to 20 recent health records; from/to are UTC dates, end exclusive", recordListQuery, async (query) => reference(await health.list(query, 20))),
    tool("health_get_record", "Read a health record by a known ID", z.strictObject({ id: recordId }), async ({ id }) => one(await health.get(id))),
    tool("health_create_record", "Save a health record explicitly requested by the user", recordCreateSchema, async (input) => one(await health.create(input))),
    tool("health_update_record", "Apply an explicitly requested update to an existing record; details, if supplied, replace existing details", z.strictObject({ id: recordId, patch: recordPatchSchema }), async ({ id, patch }) => one(await health.update(id, patch))),
  ];
};

export const createHealthSubagent = ({ health, config, layout, modelRuntime }: HealthSubagentDeps): SubagentRegistration => ({
  id: "health",
  name: "健康记录助手",
  description: "按明确请求读取、记录和修正个人健康数据，不提供医疗建议。",
  routingHint: "Delegate to health only when the user explicitly asks to read, save, or correct their personal health records/profile. Do not delegate casual disclosures, medical advice, or infer records. Do not include unrelated conversation or health details in the task. When confirming a saved record or presenting a found record, include its exact saved title or disambiguating label in the reply. The app makes that text clickable automatically. Do not construct links, show raw IDs unless asked, or say that a URL is required.",
  triggers: ["chat"],
  executionPolicy: { stateless: true, parallelAllowed: false },
  prompts: () => [builtinSection("chat", "健康记录提示词", "chat", promptPath)],
  tools: createTools(health).map(({ name, description }) => ({ name, description, triggers: ["chat"] })),
  skills: [], mcp: [], mcpBinding: false,
  runChatTask: (task, ctx) => runStatelessChatSubagent({ config, layout, modelRuntime }, {
    id: "health", task, ctx, systemPrompt: loadPrompt(promptPath), tools: createTools(health, ctx),
  }),
});
