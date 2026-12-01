import { z } from "zod";
import { isWorkspaceText } from "../../shared/workspace-text.js";
import { ASSISTANT_TEXT_LIMIT } from "../../modules/identity/domain/types.js";

// SOUL/USER 自由文本：下一轮对话注入生效；空串等于清空。
export const saveProfileSchema = z.object({
  soul: z.string().max(ASSISTANT_TEXT_LIMIT).refine(isWorkspaceText).optional().describe("助手人设自由文本（SOUL.md）"),
  user: z.string().max(ASSISTANT_TEXT_LIMIT).refine(isWorkspaceText).optional().describe("用户画像自由文本（USER.md）"),
});

export const patchProfileSchema = z.strictObject({
  field: z.enum(["soul", "user"]),
  text: z.string().max(ASSISTANT_TEXT_LIMIT).refine(isWorkspaceText),
  expectedText: z.string().describe("从服务端读取的原始文本，按字符原样比较"),
});

export const profileVersionConflictResponse = z.object({
  error: z.string(),
  code: z.literal("PROFILE_VERSION_CONFLICT"),
});

export const profileResponse = z.object({
  soul: z.string().describe("SOUL.md 内容；空串表示未设置"),
  user: z.string().describe("USER.md 内容；空串表示未设置"),
});
