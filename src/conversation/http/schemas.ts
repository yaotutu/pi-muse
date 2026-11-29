import { BUSINESS_REFERENCE_KINDS, referencesMatchContent } from "../../shared/business-reference.js";
import { AGENDA_RECEIPT_KINDS } from "../../shared/agenda-receipt.js";
import { z } from "zod";
import { isSessionId } from "../domain/session-id.js";
import { messageFeedbackResponse, messageMetadataResponse } from "./messages-contract.js";
import { sessionStatus } from "./session-status-contract.js";

export const conversationQuerySchema = z.strictObject({
  sessionId: z.string().refine(isSessionId).default("main").describe("会话标识；缺省 main"),
});

const sessionIdSchema = z.string().refine(isSessionId, "Invalid sessionId");
export const createSessionSchema = z.strictObject({ title: z.string().trim().min(1).max(200).optional() });
export const renameSessionSchema = z.strictObject({ title: z.string().trim().min(1).max(200) });
export const resetSessionSchema = z.strictObject({});
export const deleteSessionSchema = z.strictObject({
  scheduleDisposition: z.enum(["delete", "move-to-main"]).describe("删除所属任务与监控，或保留并转到 main"),
  scheduleRevision: z.string().regex(/^[a-f0-9]{64}$/).describe("最近一次读取该会话任务列表返回的确认值"),
});
export type ResetSessionRequestDto = z.infer<typeof resetSessionSchema>;
const attachmentIdSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9._-]+$/);
const attachmentNameSchema = z.string().min(1).max(200).refine(
  (value) => !value.includes("/") && !value.includes("\\") && !/[\u0000-\u001f\u007f]/.test(value),
  "Attachment name must not contain control characters, slash, or backslash",
);
const attachmentMimeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/html",
  "image/svg+xml",
  "application/json",
  "application/xml",
  "text/xml",
  "application/yaml",
  "text/yaml",
  "application/javascript",
  "text/javascript",
  "text/typescript",
  "application/sql",
  "text/css",
  "application/octet-stream",
]);
/** 大附件不能使用嵌套量词 regex：11MB 级输入会触发 regex 栈溢出。 */
const hasStandardBase64Shape = (value: string): boolean => {
  if (!value.length || value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const end = value.length - padding;
  for (let index = 0; index < end; index++) {
    const code = value.charCodeAt(index);
    const isUppercase = code >= 65 && code <= 90;
    const isLowercase = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;
    if (!isUppercase && !isLowercase && !isDigit && value[index] !== "+" && value[index] !== "/")
      return false;
  }
  return true;
};
const attachmentBase64Schema = z.string().min(1).refine(
  hasStandardBase64Shape,
  "dataBase64 must be standard Base64 with valid padding and no whitespace",
);
export const messageAttachmentSchema = z.strictObject({
  id: attachmentIdSchema.describe("客户端生成的附件稳定 ID；仅允许 ASCII 字母/数字/./-/_，不用于磁盘路径"),
  name: attachmentNameSchema.describe("用户可见原始文件名；纯展示，不用作路径，允许 Unicode"),
  mimeType: attachmentMimeSchema.describe("显式 MIME。application/octet-stream 只能依赖已知文本扩展名识别；PDF/Office/压缩包等二进制拒绝"),
  dataBase64: attachmentBase64Schema.describe("标准 Base64 字符集与 padding；服务端继续校验 canonical 编码、实际字节数、UTF-8 或图片魔数"),
});
export const runRequestSchema = z.strictObject({
  sessionId: sessionIdSchema.default("main").describe("会话标识；缺省为 main"),
  runId: z.string().min(1).max(200).describe("本轮唯一 ID；同一成功请求可幂等重放"),
  expectedRevision: z.string().min(1).max(200).describe("GET /api/conversation 返回的版本；新空会话为 empty，冲突返回 409"),
  message: z.strictObject({
    id: z.string().trim().min(1).max(200),
    content: z.string().max(32000).describe("用户输入文本；可为空串，但无文本且无附件时拒绝"),
    attachments: z.array(messageAttachmentSchema).max(4).optional().describe("随这条消息显式提交的有序附件，最多 4 项；不提供独立上传"),
  }).describe("唯一的新用户消息；失败重试使用原消息 ID、内容与附件身份"),
}).describe("增量聊天请求，响应为 AG-UI SSE；客户端不回传历史");
export const stopRequestSchema = z.strictObject({
  sessionId: sessionIdSchema.default("main").describe("会话标识；缺省为 main"),
  runId: z.string().min(1).max(200).describe("只停止该 run；迟到请求不会影响后续运行"),
});

export type RunRequestDto = z.infer<typeof runRequestSchema>;

export const sessionRecord = z.strictObject({ id: z.string(), title: z.string(), createdAt: z.string().datetime(), updatedAt: z.string().datetime(), isMain: z.boolean() });
export const sessionsResponse = z.object({ sessions: z.array(sessionRecord).describe("main 第一，其余按 updatedAt 倒序") });
export const sessionRecordResponse = z.object({ session: sessionRecord });
const scheduleCount = z.number().int().nonnegative();
const scheduleCounts = z.object({ jobs: scheduleCount, monitors: scheduleCount });
const scheduleSummary = z.object({ id: z.string(), title: z.string() });
export const sessionSchedulesResponse = z.object({
  jobs: z.array(scheduleSummary), monitors: z.array(scheduleSummary),
  scheduleRevision: z.string().regex(/^[a-f0-9]{64}$/),
});
export const resetSessionResponse = z.object({ session: sessionRecord, cancelledApprovals: scheduleCount });
export const deleteSessionResponse = z.object({
  ok: z.literal(true), removed: scheduleCounts.extend({ sessions: scheduleCount }), moved: scheduleCounts,
});
export type ResetSessionDto = z.infer<typeof resetSessionResponse>;
export type DeleteSessionDto = z.infer<typeof deleteSessionResponse>;
export const conversationAttachment = z.strictObject({
  id: z.string().describe("请求内稳定的附件 ID"),
  name: z.string().describe("用户可见原始文件名；纯展示，不是路径"),
  kind: z.enum(["image", "text"]).describe("text=严格 UTF-8 文本；image=SDK 历史中的图片块"),
  mimeType: z.string().describe("服务端按声明/魔数确认的 MIME；文本附件只返回元数据"),
  size: z.number().int().positive().describe("原始输入字节数；SDK 压缩后预览的 size 仍以原始输入为准"),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).describe("原始输入字节 SHA-256；用于重试/重放身份相等性"),
  image: z.object({
    mimeType: z.string().describe("SDK user message 实际图片块的 MIME"),
    dataBase64: z.string().describe("SDK 历史图片块的 Base64；仅作恢复预览，不在 custom entry 另存一份"),
  }).optional().describe("仅 kind=image 可有；按本条 SDK user message 的 image blocks 顺序关联，跳过文本附件"),
});
export const agendaReceiptSchema = z.strictObject({
  id: z.string(), itemId: z.string(), title: z.string(),
  kind: z.enum(AGENDA_RECEIPT_KINDS), when: z.string().optional(), timeZone: z.string().optional(),
}).describe("已保存事项的操作回执；卡片按 id 去重，查看或修改按 itemId 读取事项。");
const businessReference = z.strictObject({
  kind: z.enum(BUSINESS_REFERENCE_KINDS).describe("业务对象类型"),
  id: z.uuid().describe("业务记录的稳定 ID"),
  text: z.string().min(1).describe("对应的原文"),
  start: z.number().int().nonnegative().describe("正文中的 UTF-16 起始位置，包含"),
  end: z.number().int().positive().describe("正文中的 UTF-16 结束位置，排除"),
});
const businessReferences = z.array(businessReference).min(1).max(100);
export const businessReferenceUpdateSchema = z.strictObject({
  messageId: z.string().describe("对应的助手消息 ID"),
  content: z.string().describe("绑定引用的完整权威正文，替换流中已渲染的文本"),
  references: businessReferences,
}).refine(({ content, references }) => referencesMatchContent(content, references), {
  path: ["references"], message: "Reference spans must match assistant content",
});
export const chatMessage = z.strictObject({
  id: z.string(),
  role: z.enum(["user", "assistant", "tool"]),
  content: z.string().optional().describe("文本内容；assistant 消息可为空（纯工具轮）"),
  toolCalls: z
    .array(
      z.object({
        id: z.string().describe("工具调用 ID，与 role=tool 消息的 toolCallId 对应"),
        type: z.literal("function"),
        function: z.object({
          name: z.string().describe("工具名（read/write/schedule/...）"),
          arguments: z.string().describe("JSON 字符串形式的调用参数"),
        }),
      }),
    )
    .optional(),
  agendaReceipt: agendaReceiptSchema.optional().describe("仅服务端生成的事项回执消息；不是助手正文。"),
  references: businessReferences.optional().describe("已绑定到助手正文的业务对象引用，按起点排序。"),
  toolCallId: z.string().optional().describe("role=tool 时对应的调用 ID"),
  isError: z.boolean().optional().describe("仅 role=tool；true 表示工具执行失败，不可反馈"),
  attachments: z.array(conversationAttachment).optional().describe("仅 role=user；按提交顺序返回元数据，文本正文不回灌到普通气泡"),
  metadata: messageMetadataResponse.optional().describe("仅 role=user/assistant；PI 执行事实的业务投影，tool 不可评价所以不返回"),
  feedback: messageFeedbackResponse.optional().describe("仅 role=user/assistant；当前反馈投影"),
}).superRefine((message, context) => {
  if (message.role !== "assistant" && message.agendaReceipt)
    context.addIssue({ code: "custom", message: "agendaReceipt is only valid on assistant messages" });
  if (message.references && (message.role !== "assistant" || message.agendaReceipt ||
      !referencesMatchContent(message.content ?? "", message.references)))
    context.addIssue({ code: "custom", path: ["references"], message: "Reference spans must match assistant content" });
  if (message.role !== "user" && message.attachments)
    context.addIssue({ code: "custom", message: "attachments are only valid on user messages" });
  if (message.attachments?.some((attachment) => attachment.kind !== "image" && attachment.image))
    context.addIssue({ code: "custom", message: "only image attachments may include image data" });
  if (message.role === "tool" && (message.metadata || message.feedback))
    context.addIssue({ code: "custom", message: "tool messages cannot carry feedback metadata" });
  if (message.role !== "tool" && (!message.metadata || !message.feedback))
    context.addIssue({ code: "custom", message: "user and assistant messages require metadata and feedback" });
  if (message.role !== "tool" && message.isError)
    context.addIssue({ code: "custom", message: "isError is only valid on tool messages" });
});
export const conversationResponse = z.object({
  sessionId: z.string().describe("公开会话 id；reset 后保持不变"),
  piSessionId: z.string().nullable().describe("当前会话绑定的 PI 会话 ID；合法但不存在/已删除会话为 null"),
  revision: z.string().describe("pi 当前叶子版本；空会话为 empty，发送时作为 expectedRevision"),
  messages: z.array(chatMessage).describe("服务端权威历史（含工具投影）；客户端不得回写"),
  lastRun: sessionStatus.nullable().describe("当前进行中或最近一次已结束运行的展示状态快照；无记录或不存在会话时为 null"),
});

export type SessionDto = z.infer<typeof sessionRecord>;

export type ChatMessageDto = z.infer<typeof chatMessage>;
export type ConversationSnapshotDto = z.infer<typeof conversationResponse>;
