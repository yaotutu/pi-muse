import { z } from "zod";
import { MEMORY_TEXT_LIMIT } from "../domain/types.js";

export const memoriesQuerySchema = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("按关键词子串检索（忽略大小写）；省略时返回全部记忆"),
  limit: z
    .preprocess(
      (value) => (typeof value === "string" && /^[1-9]\d*$/.test(value) ? Number.parseInt(value, 10) : value),
      z.number().int().min(1).max(10),
    )
    .optional()
    .describe("传入 q 时的最大返回条数（1–10，默认 10）"),
  sort: z.enum(["updatedAt", "createdAt"]).optional().describe("排序字段，默认 updatedAt"),
  order: z.enum(["asc", "desc"]).optional().describe("排序方向，默认 desc"),
});
export const createMemorySchema = z.object({
  text: z.string().trim().min(1).max(MEMORY_TEXT_LIMIT).describe("要记住的事实，用户语言，简明"),
  source: z.string().max(200).optional().describe("来源标记，默认 Apps UI"),
});
export const updateMemorySchema = z.object({
  text: z.string().trim().min(1).max(MEMORY_TEXT_LIMIT).describe("修改后的记忆文本"),
});

export const memoryItem = z.object({
  id: z.string(),
  text: z.string(),
  source: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const memoriesResponse = z.object({
  memories: z.array(memoryItem).describe("长期记忆条目列表；传入 q 时按更新时间倒序返回匹配项"),
});
export type MemoriesResponseDto = z.infer<typeof memoriesResponse>;
export const deleteMemoryResponse = z.object({
  ok: z.literal(true),
  id: z.string().describe("已删除的记忆条目 ID"),
});
export type DeleteMemoryResponseDto = z.infer<typeof deleteMemoryResponse>;

export type MemoryDto = z.infer<typeof memoryItem>;
