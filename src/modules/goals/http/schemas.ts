import { z } from "zod";

export const goalsQuerySchema = z.strictObject({
  status: z.enum(["active", "paused", "completed", "archived"]).optional().describe("按状态过滤"),
  category: z.string().trim().min(1).max(40).optional().describe("按分类过滤"),
  sort: z.enum(["updatedAt", "createdAt"]).optional().describe("排序字段，默认 updatedAt"),
  order: z.enum(["asc", "desc"]).optional().describe("排序方向，默认 desc"),
});
export const createGoalSchema = z.object({
  title: z.string().trim().min(1).max(160).describe("目标标题"),
  description: z.string().max(2000).optional(),
  category: z.string().max(40).optional().describe("分类如 fitness/study，默认 general"),
  milestones: z.array(z.string().trim().min(1).max(160)).max(30).optional().describe("里程碑标题列表"),
});
export const updateGoalSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(2000).optional(),
  category: z.string().max(40).optional(),
  status: z.enum(["active", "paused", "completed", "archived"]).optional().describe(
    "completed 会自动勾掉全部里程碑；重新激活不回退勾选记录",
  ),
});

export const goalView = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  status: z.enum(["active", "paused", "completed", "archived"]),
  milestones: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      done: z.boolean(),
      doneAt: z.string().optional(),
    }),
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const goalsResponse = z.object({
  goals: z.array(goalView).describe("长期目标列表"),
});
export type GoalsResponseDto = z.infer<typeof goalsResponse>;
export const deleteGoalResponse = z.object({
  ok: z.literal(true),
  id: z.string().describe("已删除的目标 ID"),
});
export type DeleteGoalResponseDto = z.infer<typeof deleteGoalResponse>;

export type GoalDto = z.infer<typeof goalView>;
