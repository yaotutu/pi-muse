import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { z } from "zod";
import { loadPrompt } from "../../../agent/prompts/loader.js";
import { builtinSection, runStatelessChatSubagent } from "../../../agent/subagents/chat.js";
import type { SubagentChatRunContext, SubagentRegistration } from "../../../agent/subagents/domain/types.js";
import type { SubagentRuntimeDeps } from "../../../agent/subagents/runner.js";
import { currentTimeTool } from "../../../agent/tools/current-time.js";
import { recordCreateSchema, versionedRecordPatchSchema, recordListQuery, recordId, profilePatchSchema } from "../http/health-contract.js";
import type { HealthRecord } from "../domain/types.js";
import { HealthRecordConflict, InvalidRecordDetails, type HealthService } from "../domain/service.js";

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
        if (error instanceof HealthRecordConflict) {
          return { content: [{ type: "text", text: "Health record changed; no update was saved. Do not retry this write automatically." }], details: undefined, isError: true };
        }
        if (!(error instanceof InvalidRecordDetails)) throw error;
        return { content: [{ type: "text", text: "Details or related record do not match the record kind" }], details: undefined, isError: true };
      }
    },
  });
};

/** 从实际记录值生成可直接放进回复的词组。 */
const healthChatPhrase = (record: HealthRecord): string | undefined => {
  switch (record.kind) {
    case "water":
      if (record.details.volumeMl !== undefined) return `喝水 ${record.details.volumeMl} 毫升`;
      break;
    case "body":
      if (record.details.weightKg !== undefined) return `体重 ${record.details.weightKg} 公斤`;
      break;
    case "sleep":
      if (record.details.durationMinutes !== undefined) {
        const hours = Math.floor(record.details.durationMinutes / 60);
        const minutes = record.details.durationMinutes % 60;
        const duration = [hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(" ");
        return `睡了 ${duration || "0 分钟"}`;
      }
      break;
  }
};

const createTools = (health: HealthService, ctx?: SubagentChatRunContext) => {
  const reference = (records: HealthRecord[]) => {
    // 标题可重复；使用可显示的时间和 ID 后缀生成稳定、可定位的聊天标签。
    const results = records.map((record) => ({
      ...record,
      chatPhrase: healthChatPhrase(record),
      label: `${record.title}（${record.occurredAt}，${record.id.slice(0, 8)}）`,
    }));
    ctx?.recordBusinessReferences?.(results.flatMap(({ id, title, label, chatPhrase, kind, details }) => {
      const target = { kind: "health_record" as const, id, title, label };
      const phrases = chatPhrase ? [chatPhrase] : [];
      if (kind === "water" && details.volumeMl !== undefined) {
        phrases.push(`饮水 ${details.volumeMl} 毫升`, `喝了 ${details.volumeMl} 毫升水`);
      }
      if (kind === "sleep" && chatPhrase) {
        phrases.push(chatPhrase.replace("睡了", "共睡"));
        phrases.push(chatPhrase.replace("睡了 ", "共睡 ").replace(/(?<=\d) (?=[小时分钟])/g, "").replace("小时 ", "小时"));
      }
      // 中文回复常省略数字两侧的空格，两种排版都绑定到同一个记录。
      return [target, ...phrases.flatMap((phrase) => [
        { ...target, label: phrase },
        { ...target, label: phrase.replaceAll(" ", "") },
      ])];
    }));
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
    tool("health_update_record", "Apply an explicitly requested update to an existing record; expectedVersion must come from the record read; details, if supplied, replace existing details", z.strictObject({ id: recordId, patch: versionedRecordPatchSchema }), async ({ id, patch: { expectedVersion, ...patch } }) => one(await health.update(id, patch, expectedVersion))),
  ];
};

export const createHealthSubagent = ({ health, config, layout, modelRuntime }: HealthSubagentDeps): SubagentRegistration => ({
  id: "health",
  name: "健康记录助手",
  description: "按明确请求读取、记录和修正个人健康数据，不提供医疗建议。",
  routingHint: "Delegate to health only when the user explicitly asks to read, save, or correct their personal health records/profile. Do not delegate casual disclosures, medical advice, or infer records. Do not include unrelated conversation or health details in the task. Confirm saves after the tool succeeds, in natural language focused on the recorded fact. Skip introductory narration about delegation. In Chinese, use the supplied chatPhrase verbatim when it fits the sentence and uniquely identifies the record, for example 已记录喝水 410 毫升. Do not echo a stored title solely to create a link. Mention a meaningful title when it helps the user identify the record. Do not construct links, show raw IDs unless asked, or say that a URL is required.",
  triggers: ["chat"],
  executionPolicy: { stateless: true, parallelAllowed: false },
  prompts: () => [builtinSection("chat", "健康记录提示词", "chat", promptPath)],
  tools: createTools(health).map(({ name, description }) => ({ name, description, triggers: ["chat"] })),
  skills: [], mcp: [], mcpBinding: false,
  runChatTask: (task, ctx) => runStatelessChatSubagent({ config, layout, modelRuntime }, {
    id: "health", task, ctx, systemPrompt: loadPrompt(promptPath), tools: createTools(health, ctx),
  }),
});
