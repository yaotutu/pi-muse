import { z } from "zod";
import { isWorkspaceText } from "../../../shared/workspace-text.js";
import { ASSISTANT_TEXT_LIMIT } from "../../../modules/identity/domain/types.js";
import { workspaceIncludeDiagnosticSchema } from "../../../workspace/http/workspace-includes-contract.js";

// 共享助手指令：下一轮对话注入生效；空串等于清空。
export const saveInstructionsSchema = z.strictObject({ instructions: z.string().max(ASSISTANT_TEXT_LIMIT).refine(isWorkspaceText).describe("共享助手指令；各会话下一轮重读，不扩大权限。空串清空") });

export const patchInstructionsSchema = saveInstructionsSchema.extend({
  expectedInstructions: z.string().describe("从服务端读取的助手指令原文，按字符原样比较"),
});

export const instructionsVersionConflictResponse = z.object({
  error: z.string(),
  code: z.literal("INSTRUCTIONS_VERSION_CONFLICT"),
});

export const instructionsResponse = z.object({
  instructions: z.string().describe("各聊天会话共用的助手指令文本（AGENTS.md）"),
  includes: z.array(workspaceIncludeDiagnosticSchema).describe("文档顶部 YAML frontmatter `include:` 引用展开诊断"),
});
export type InstructionsDto = z.infer<typeof instructionsResponse>;
