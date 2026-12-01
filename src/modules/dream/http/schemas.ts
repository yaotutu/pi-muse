import { z } from "zod";

export const dreamTargetSchema = z
  .enum(["user", "soul", "instructions", "memory"])
  .describe(
    "笔记归属目标：user=全局 USER.md，soul=全局 SOUL.md，instructions=全局助手指令 AGENTS.md，memory=按需检索的长期记忆",
  );
export const updateDreamSchema = z.strictObject({
  enabled: z.boolean().describe("是否启用 Dream 后台自动记忆整理"),
});
export const resolveDreamPendingSchema = z.object({
  action: z
    .enum(["apply", "dismiss"])
    .describe("apply=按选定归属写入对应存储并移除待决项；dismiss=丢弃该建议不写入"),
  target: dreamTargetSchema
    .optional()
    .describe("追加建议可改选归属；memoryChange 建议固定作用于原记忆，请省略 target"),
});

export const dreamTargetView = z.enum(["user", "soul", "instructions", "memory"]);
export const dreamPendingItem = z.object({
  sourceSessionId: z.string().optional().describe("建议来源会话，仅用于溯源。应用时仍写入全局目标"),
  id: z.string().describe("待决建议 ID"),
  text: z.string().describe("追加或编辑建议的新文本；删除建议为原记忆文本"),
  memoryChange: z.object({
    op: z.enum(["edit", "delete"]),
    id: z.string().describe("要修改或删除的原记忆 ID"),
    expectedVersion: z.object({ text: z.string(), updatedAt: z.string() }),
  }).optional().describe("整理时服务端读取的原记忆版本；用于展示和应用时的严格版本检查"),
  suggestedTarget: dreamTargetView.describe("模型建议归属"),
  reason: z
    .enum(["ambiguous", "global_from_session", "no_purpose"])
    .describe(
      "未直接落盘的原因：ambiguous=模型不确定归属或既有记忆改动需要审核，global_from_session=会话提出的全局资料或助手指令建议，no_purpose=会话未声明 `## 会话用途`",
    ),
  createdAt: z.string().describe("生成时间（ISO 8601）"),
});
export const dreamPendingConflictResponse = z.object({
  error: z.string(),
  code: z.enum(["stale_memory", "conflict"]),
});
export const dreamRunView = z.object({
  at: z.string().describe("本次整理开始时间（ISO 8601）"),
  status: z
    .enum(["running", "completed", "failed", "partial"])
    .describe(
      "running=执行中，completed=全部成功并已推进游标，partial=部分目标已写入后失败（游标未推进），failed=未产生写入",
    ),
  changed: z.array(dreamTargetView).describe("本次实际发生写入的目标"),
  processed: z.number().int().nonnegative().describe("本次待整理段的新消息条数"),
  error: z.string().optional().describe("受控错误说明；不含原始模型/文件载荷"),
});
export const dreamOverviewResponse = z.object({
  enabled: z.boolean(), cursors: z.record(z.string(), z.string()), lastRun: dreamRunView.optional(), pending: z.array(dreamPendingItem),
  intervalHours: z.number().int().positive(), running: z.boolean(),
});
export type DreamPendingDto = z.infer<typeof dreamPendingItem>;
export type DreamOverviewDto = z.infer<typeof dreamOverviewResponse>;
