import { z } from "zod";

export const identitySchema = z.object({
  name: z.string().trim().min(1).max(80).optional().describe("助手名字，注入每轮对话"),
  tone: z.enum(["warm", "concise", "thoughtful"]).optional().describe("语气"),
  avatar: z.string().max(40).optional(),
  showChatUpdates: z.boolean().optional(),
});

export const identityView = z.object({
  name: z.string(),
  tone: z.string(),
  avatar: z.string().optional(),
  showChatUpdates: z.boolean().optional(),
});
export const identitySnapshot = z.object({
  identity: identityView,
});

export type IdentitySnapshotDto = z.infer<typeof identitySnapshot>;
