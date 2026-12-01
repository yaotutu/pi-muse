import { patchProfileSchema, profileResponse, profileVersionConflictResponse, saveProfileSchema } from "./schemas.js";
import { workspaceEvents, WORKSPACE_SSE_DESCRIPTION } from "./workspace-events-contract.js";
import * as files from "./workspace-files-contract.js";
import { z } from "zod";
import { errorResponse } from "../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../http/contracts/endpoint-spec.js";

export const workspaceFilesEndpoints: EndpointSpec[] = [
  // ---- 工作区文件（手动管理；模型写入仍走审批工具）----
  {
    operationId: "listWorkspaceFiles",
    method: "get", path: "/api/workspace/files", tag: "工作区文件", summary: "列出工作区文件目录",
    hint: "没有 scope/sessionId 选择器，所有请求指向唯一 DATA_DIR/workspace/。path 相对所选根，默认 `.`。返回目录优先、名称升序；目录超过 1000 项返回 413，不截断。符号链接与特殊文件不返回。",
    auth: true, query: files.workspaceListQuerySchema, response: files.workspaceListResponse,
    errorResponses: {
      400: { description: "非法选择器/路径或目录不是普通目录", schema: errorResponse },
      404: { description: "会话或目录不存在", schema: errorResponse },
      413: { description: "目录超过 1000 项", schema: errorResponse },
    },
  },
  {
    operationId: "readWorkspaceFile",
    method: "get", path: "/api/workspace/files/content", tag: "工作区文件", summary: "完整打开或下载工作区文件",
    hint: "读取现存普通文件，最大 8388608 字节，超过返回 413。kind=text 要求严格 UTF-8 且无 NUL，返回完整 content；PNG/JPEG/GIF/WebP 仅在魔数确认后返回 image，其余为 binary；image/binary 返回 dataBase64 与 mimeType。SVG/HTML 按文本原样返回，客户端必须按不可信文本展示而非执行。路径逐段拒绝符号链接，不透出绝对路径。",
    auth: true, query: files.workspaceContentQuerySchema, response: files.workspaceContentResponse,
    errorResponses: {
      400: { description: "非法路径、目标是目录/符号链接或非普通文件", schema: errorResponse },
      404: { description: "会话或文件不存在", schema: errorResponse },
      413: { description: "文件超过下载上限", schema: errorResponse },
    },
  },
  {
    operationId: "createWorkspaceTextFile",
    method: "post", path: "/api/workspace/files/text", tag: "工作区文件", summary: "手动新建文本文件",
    hint: "调用前客户端必须向用户展示完整新内容并获得明确确认，confirmed:true 只表达这个已完成的确认，不创建 preview token、版本协议或服务端审批记录。仅新建；目标存在返回 409。content 最大 100000 UTF-8 字节、必须无 NUL 且是有效 Unicode；路径每段仅允许 ASCII 字母/数字/./-/_。成功返回实际写入后的完整文本详情。",
    auth: true, request: files.workspaceCreateTextSchema, response: files.workspaceTextWriteResponse,
    errorResponses: {
      400: { description: "未显式确认、非法路径/文本或路径不安全", schema: errorResponse },
      404: { description: "会话不存在", schema: errorResponse },
      409: { description: "目标文件已存在", schema: errorResponse },
      413: { description: "文本超过 100000 字节", schema: errorResponse },
    },
  },
  {
    operationId: "updateWorkspaceTextFile",
    method: "put", path: "/api/workspace/files/text", tag: "工作区文件", summary: "手动保存文本文件",
    hint: "调用前客户端必须向用户展示完整 before/after 并获得明确确认；confirmed:true 表达该确认。仅更新已存在普通文本文件，缺失返回 404。content 最大 100000 UTF-8 字节、必须无 NUL 且是有效 Unicode；路径每段仅允许 ASCII 字母/数字/./-/_。服务端用同目录临时文件提交，不截断旧文件；最后一次成功保存生效，不提供版本冲突协议或自动重试。成功返回实际写入后的完整文本详情。手动保存后，旧 pending 模型审批因基准版本变化不能覆盖。",
    auth: true, request: files.workspaceUpdateTextSchema, response: files.workspaceTextWriteResponse,
    errorResponses: {
      400: { description: "未显式确认、非法路径/文本或路径不安全", schema: errorResponse },
      404: { description: "会话或文件不存在", schema: errorResponse },
      409: { description: "提交后无法读回结果", schema: errorResponse },
      413: { description: "文本超过 100000 字节", schema: errorResponse },
    },
  },
  {
    operationId: "deleteWorkspaceFile",
    method: "delete", path: "/api/workspace/files", tag: "工作区文件", summary: "删除工作区普通文件",
    hint: "仅删除现存普通文件；目录、符号链接与特殊文件拒绝，不提供目录删除、重命名、回收站或版本树。成功返回 ok:true 与选择器/path。",
    auth: true, query: files.workspaceDeleteQuerySchema, response: files.workspaceDeleteResponse,
    errorResponses: {
      400: { description: "非法路径、目标是目录/符号链接或非普通文件", schema: errorResponse },
      404: { description: "会话或文件不存在", schema: errorResponse },
    },
  },
];

export const profileEndpoints: EndpointSpec[] = [
  // ---- 人设 ----
  {
    operationId: "getProfile",
    method: "get", path: "/api/profile", tag: "人设", summary: "读取 SOUL/USER 人设文本",
    hint: "读取全局 workspace/assistant/SOUL.md（助手灵魂与人设定位）与 workspace/assistant/USER.md（用户画像与背景偏好）的原始文本内容；未设置或文件不存在时对应字段返回空串，不创建任何文件。两者均支持在文件最顶部使用 YAML frontmatter `include:` 引用同工作区内相对路径纯文本文件（模型注入前实时展开，缺失文件静默跳过，本接口仍返回原始文本）。如需编辑人设，通过 PATCH /api/profile 按读取版本保存。",
    auth: true, response: profileResponse,
  },
  {
    operationId: "updateProfile",
    method: "put", path: "/api/profile", tag: "人设", summary: "保存 SOUL/USER 人设",
    hint: "原样保存（含顶部 YAML frontmatter `include:` 引用），下一轮对话注入前自动展开可用引用（缺失引用不影响保存或运行）；传空串等于清空该段人设。",
    auth: true, request: saveProfileSchema, response: profileResponse,
  },
  {
    operationId: "patchProfile",
    method: "patch", path: "/api/profile", tag: "人设", summary: "按版本保存单个人设文件",
    hint: "仅保存 field 指定的文件。expectedText 必须与当前原文逐字符相同；不一致时返回 409。空串可清空内容，保存从下一轮对话生效。",
    auth: true, request: patchProfileSchema, response: profileResponse,
    errorResponses: {
      409: { description: "人设版本已变更，请重新读取并核对当前原文", schema: profileVersionConflictResponse },
    },
  },
];

export const eventsEndpoints: EndpointSpec[] = [
  // ---- 工作区实时状态推送（独立命名 SSE，不与聊天流共用事件）----
  {
    operationId: "subscribeEvents",
    method: "get", path: "/api/events", tag: "通知", summary: "工作区实时状态推送流（SSE）",
    hint: WORKSPACE_SSE_DESCRIPTION,
    auth: true, response: z.object({}).describe("SSE 流"),
    sse: {
      // 流描述直接复用契约模块的单一事实源；事件表由 workspaceEvents 生成，
      // 事件表由契约维护：状态类事件直接携带可展示投影，conversation_updated 只触发权威历史重读。
      description: WORKSPACE_SSE_DESCRIPTION,
      events: workspaceEvents,
    },
  },
];
