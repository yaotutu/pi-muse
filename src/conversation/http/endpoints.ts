import { createSessionSchema, renameSessionSchema, resetSessionSchema, deleteSessionSchema, conversationQuerySchema, runRequestSchema, stopRequestSchema, sessionsResponse, sessionRecordResponse, resetSessionResponse, sessionSchedulesResponse, deleteSessionResponse, conversationResponse } from "./schemas.js";
import { sseEvents, SSE_EVENT_ORDER } from "./sse-events-contract.js";
import * as message from "./messages-contract.js";
import * as status from "./session-status-contract.js";
import { z } from "zod";
import { errorResponse } from "../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../http/contracts/endpoint-spec.js";

export const sessionsEndpoints: EndpointSpec[] = [
  { operationId: "listSessions", method: "get", path: "/api/sessions", tag: "会话", summary: "列出会话", auth: true, response: sessionsResponse,
    hint: "main 永远存在且排第一；专题会话按 updatedAt 倒序。元数据与 pi 会话 id 独立；GET 不创建会话。" },
  { operationId: "createConversationSession", method: "post", path: "/api/sessions", tag: "会话", summary: "创建专题会话", auth: true, request: createSessionSchema, response: sessionRecordResponse,
    hint: "服务端生成 UUID；title 缺省为新会话。只创建元数据和会话目录，不调用模型。写入结果未明先读取列表核对，不自动重发。" },
  { operationId: "getSession", method: "get", path: "/api/sessions/:sessionId", tag: "会话", summary: "读取会话", auth: true, response: sessionRecordResponse, hint: "sessionId 只接受 main 或 UUID。不存在返回 404，不隐式创建。" },
  { operationId: "renameSession", method: "patch", path: "/api/sessions/:sessionId", tag: "会话", summary: "修改会话标题", auth: true, request: renameSessionSchema, response: sessionRecordResponse, hint: "title trim 后 1–200 字符。main 的标题固定为默认会话。最后成功保存生效。" },
  { operationId: "resetSession", method: "post", path: "/api/sessions/:sessionId/reset", tag: "会话", summary: "重置会话历史", auth: true, request: resetSessionSchema, response: resetSessionResponse,
    hint: "取消运行和待审批，清空 pi JSONL 与消息反馈；公开 sessionId 不变，piSessionId 换新。保留标题、任务、监控和全局资料。历史不可恢复；调用前用户须明确确认。结果未明先回读，不自动重发。" },
  { operationId: "getSessionSchedules", method: "get", path: "/api/sessions/:sessionId/schedules", tag: "会话", summary: "列出删除会话时受影响的任务", auth: true, response: sessionSchedulesResponse,
    hint: "列出会话所属的定时任务和网页监控，包括暂停和已完成项。scheduleRevision 用于绑定删除确认时的任务清单。GET 不创建会话。" },
  { operationId: "deleteSession", method: "delete", path: "/api/sessions/:sessionId", tag: "会话", summary: "删除专题会话", auth: true, request: deleteSessionSchema, response: deleteSessionResponse,
    hint: "显式选择删除任务/监控，或保留并转归 main。主会话不可删除。任务列表有变化时返回 409 SESSION_SCHEDULES_CHANGED，保留任务而原会话任务正在执行时返回 409 SESSION_JOB_RUNNING。删除会话历史、反馈并关闭在途聊天。保留任务时待投递监控通知随任务转移。", errorResponses: { 409: { description: "确认清单有变化、原会话的任务仍在执行，或会话不可删除", schema: errorResponse } } },
];

export const conversationHistoryEndpoints: EndpointSpec[] = [
  {
    operationId: "getConversation",
    method: "get", path: "/api/conversation", tag: "会话", summary: "读取会话权威历史",
    hint: "刷新/恢复时同步历史用；历史只读，客户端不要回写。合法但不存在、已删除或正在删除的 ID 返回 200 {piSessionId:null, messages:[], revision:'empty', lastRun:null}，不创建会话或工作区，不使其出现在列表；非法 ID 返回 400。空历史不代表会话存在，存在性以 GET /api/sessions 为准。lastRun 返回当前进行中或最近一次已结束运行的展示状态快照，便于客户端冷启动后区分仍在跑/已完成/已失败/已停止。消息含工具投影（toolCalls 与 role=tool 消息按 toolCallId 关联）；user/assistant 消息必带 metadata（PI entry 时间、chat/job/notification 可靠来源、run/job/notification 关联与 feedbackAvailable）和当前 feedback。role=user 还可有 attachments；每项为 id/name/kind/mimeType/size/sha256，kind=image 还可带 image:{mimeType,dataBase64} 并按本条 SDK user 的 image blocks 顺序关联，文本正文不自动展开。文件/模型原始错误在进入模型上下文与历史前脱敏，文件缺失使用受控提示，不返回服务端绝对路径。",
    auth: true, query: conversationQuerySchema, response: conversationResponse,
  },
];

export const messageFeedbackEndpoints: EndpointSpec[] = [
  // ---- 消息反馈（独立业务层，持久化于 main.sqlite；不触发模型，不修改 PI 历史）----
  {
    operationId: "listMessageFeedback",
    method: "get", path: "/api/sessions/:sessionId/messages/feedback", tag: "消息反馈",
    summary: "按条件查询会话内有反馈的消息列表",
    hint:
      "按 sessionId+piSessionId 列出仍存在历史中的有反馈消息，可用 saved=true|false 与 reaction=like|dislike 过滤；省略条件返回所有产生过反馈（reaction/saved/comments 非空）的消息。" +
      "按最后反馈时间倒序排列；reset 后旧 piSessionId 返回 409。",
    auth: true, query: message.messageFeedbackListQuerySchema, response: message.messageFeedbackListResponse,
    errorResponses: {
      400: { description: "非法 sessionId、piSessionId 或过滤参数", schema: errorResponse },
      404: { description: "会话不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getMessageFeedback",
    method: "get", path: "/api/sessions/:sessionId/messages/:messageId/feedback", tag: "消息反馈",
    summary: "读取消息当前反馈",
    hint:
      "按 sessionId+piSessionId+messageId 读取用户/助手消息的当前喜欢/不喜欢、收藏（saved）与全部评论。piSessionId 必填；" +
      "reset 后旧 piSessionId 返回 409。会话不存在返回 404，非法参数返回 400。工具结果和未落盘/当前生成中的消息不可反馈，按目标不存在返回 404。本接口不触发模型、不追加聊天消息，也不改变对话 revision。",
    auth: true, query: message.messageTargetSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法 sessionId、messageId 或 piSessionId", schema: errorResponse },
      404: { description: "会话或可反馈消息不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "listMessageFeedbackEvents",
    method: "get", path: "/api/sessions/:sessionId/messages/:messageId/feedback/events", tag: "消息反馈",
    summary: "读取消息原始反馈事件",
    hint:
      "返回该消息的完整操作历史：reaction 变更/撤销、saved 收藏变更、评论新增、编辑（旧新文本）与删除（删除前文本），均带服务端时间与 ID。事件只追加到 main.sqlite 消息反馈表，不进入 PI branch 或模型上下文；会话 reset/delete 级联删除。",
    auth: true, query: message.messageTargetSchema, response: message.messageFeedbackEventsResponse,
    errorResponses: {
      400: { description: "非法 sessionId、messageId 或 piSessionId", schema: errorResponse },
      404: { description: "会话或可反馈消息不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "setMessageReaction",
    method: "put", path: "/api/sessions/:sessionId/messages/:messageId/feedback/reaction", tag: "消息反馈",
    summary: "设置或撤销喜欢/不喜欢",
    hint:
      "reaction 为 like/dislike/null；like 与 dislike 互斥，null 撤销当前反应；不影响 saved 收藏与评论。重复设置当前值不追加事件。成功返回完整当前反馈。反馈不触发模型、不追加聊天消息，也不改变 expectedRevision；同一会话内以前已落盘消息可在流式运行期间反馈。",
    auth: true, request: message.reactionRequestSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法请求、reaction 或目标 ID", schema: errorResponse },
      404: { description: "会话、消息或评论不存在；工具/未落盘/当前生成中目标不可反馈", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "setMessageSaved",
    method: "put", path: "/api/sessions/:sessionId/messages/:messageId/feedback/saved", tag: "消息反馈",
    summary: "设置或取消消息收藏",
    hint:
      "saved 为布尔值，与 like/dislike 独立并存；重复设置当前值不追加事件。成功返回完整当前反馈。不触发模型、不追加聊天消息，也不改变 expectedRevision；同一会话内以前已落盘消息可在流式运行期间操作。",
    auth: true, request: message.savedRequestSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法请求、saved 或目标 ID", schema: errorResponse },
      404: { description: "会话或可反馈消息不存在；工具/未落盘/当前生成中目标不可操作", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "addMessageComment",
    method: "post", path: "/api/sessions/:sessionId/messages/:messageId/feedback/comments", tag: "消息反馈",
    summary: "新增消息评论",
    hint:
      "text 先 trim，必须非空且最多 4000 字符。支持多条评论；ID 与 createdAt/updatedAt 由服务端生成。成功返回完整当前反馈。",
    auth: true, request: message.createCommentRequestSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法请求、piSessionId、messageId 或空/超长评论", schema: errorResponse },
      404: { description: "会话或可反馈消息不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "editMessageComment",
    method: "patch", path: "/api/sessions/:sessionId/messages/:messageId/feedback/comments/:commentId", tag: "消息反馈",
    summary: "编辑消息评论",
    hint:
      "text 先 trim，必须非空且最多 4000 字符。成功返回完整当前反馈；原始事件保留编辑前后文本。相同文本不追加事件；评论不存在返回 404。",
    auth: true, request: message.updateCommentRequestSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法请求或空/超长评论", schema: errorResponse },
      404: { description: "会话、消息或评论不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
  {
    operationId: "deleteMessageComment",
    method: "delete", path: "/api/sessions/:sessionId/messages/:messageId/feedback/comments/:commentId", tag: "消息反馈",
    summary: "删除消息评论",
    hint:
      "删除当前评论并保留删除前文本的原始事件；重复删除返回 404，不冒充成功。piSessionId 为查询参数。成功返回完整当前反馈。",
    auth: true, query: message.messageTargetSchema, response: message.messageFeedbackResponse,
    errorResponses: {
      400: { description: "非法目标 ID 或 piSessionId", schema: errorResponse },
      404: { description: "会话、消息或评论不存在", schema: errorResponse },
      409: { description: "piSessionId 不是该会话当前会话，或会话正在删除", schema: errorResponse },
      503: { description: "服务正在关闭；本次反馈未保存", schema: errorResponse },
    },
  },
];

export const conversationRunEndpoints: EndpointSpec[] = [
  // ---- 增量聊天（AG-UI SSE 输出）----
  {
    operationId: "runConversation",
    method: "post", path: "/api/conversation/run", tag: "会话", summary: "提交一条用户消息（SSE 流）",
    hint: `提交 message 和 expectedRevision；版本冲突 409 后重新读取历史。仅接受已存在的会话；删除进行中返回 409 SESSION_DELETING，客户端不自动重试旧 ID。事件顺序：${SSE_EVENT_ORDER}。` +
      "message.attachments 最多 4 项，随本条消息一次性提交：PNG/JPEG/GIF/WebP 单图最大 8MiB，全部原始字节合计最大 8MiB，严格 UTF-8 文本合计最大 100000 字节；请求体上限 12MiB，超限在 SSE/历史/模型开始前返回 413 REQUEST_TOO_LARGE。图片需要当前单业务模型支持视觉，服务端不自动换模型、不静默丢图；PDF/Office/压缩包及其他二进制拒绝，SVG/HTML 只按不可信文本处理。completed 重放或失败显式重试必须保持附件顺序与字节 SHA-256 身份一致。" +
      "主模型可调用 database 工具自主操作 main 托管 SQLite：可查询、写入、建表、改列和删表，无逐次 SQL 审批或表级权限。该工具不接受任意文件路径、不附加外部数据库或加载扩展；文件 write/edit 的审批边界不变。" +
      "database 的调用/结果按现有 tools.presentation 的 hidden/summary 投影，工具帧隐藏 SQL 参数和原始行；模型仍可能在最终回答中引用结果。Stop 不保证中断已开始的同步 SQL，已提交修改不会因稍后取消而撤销。结果未明先查询核对，不自动重放。" +
      "主模型可在本轮调用 subagent 工具将专职任务路由至服务端已注册且开放 chat 触发的专职 Subagent（如 sms、browser），子会话返回结果后主模型继续；这不是独立后台任务队列，不提供创建子任务的 HTTP 接口（可通过 GET /api/subagents 检视全部 Subagent 配置）。" +
      "工具参数统一为 {mode: 'single'|'parallel'|'chain', tasks: [{agent, task}]}；最多 8 项，最多 4 个子会话并发，链式用 {previous} 引用上一步结果，失败即停止；独占资源类 Subagent（如 browser）在 parallel 模式下会被拒绝。" +
      "subagent 的客户端卡片按 tools.presentation 的 hidden/summary 策略显示，参数正文不透出；父 SSE 不直接嵌套子会话聊天流或暴露原始工具详情。" +
      "所有 Subagent 均遵循纯函数语义（无跨次聊天上下文），仅在单次执行周期内拥有独立内存会话记录，所有会话共用同一个扁平工作区，不创建任何子目录；写工作区规则仍走版本绑定人工审批，审批 sessionId/runId 绑定父运行。客户端断开 HTTP 流仅解除本次流订阅，不会取消服务端运行（含子代理与审批），服务端会在后台继续完成并持久化历史；仅显式 POST /api/conversation/stop、单轮超时、会话重置/删除或服务关闭会同时取消并等待子会话清理；不会在服务重启后自动续跑。断线重连后可调用 GET /api/conversation/stream 重挂正在运行的聊天流。",
    auth: true, request: runRequestSchema, response: z.object({}).describe("SSE 流"),
    errorResponses: {
      400: { description: "非法消息、附件或会话 ID；未创建可见用户轮", schema: errorResponse },
      409: { description: "历史版本、运行或消息身份冲突，会话正删除或会话正忙；重新核对，不自动重发", schema: errorResponse },
      413: { description: "run JSON 请求体超过 12MiB；SSE、历史与模型均未开始", schema: errorResponse },
      503: { description: "模型未配置或服务正关闭；本次消息未接纳", schema: errorResponse },
    },
    sse: {
      description: "AG-UI 事件流（text/event-stream，每帧 data: <JSON>）；断开连接不影响服务端继续完成本轮执行",
      events: sseEvents,
    },
  },
  {
    operationId: "streamConversationRun",
    method: "get", path: "/api/conversation/stream", tag: "会话", summary: "重挂进行中的聊天运行流（SSE）",
    hint: "断线重连、切换页面或 App 回到前台后，按 (sessionId, runId) 重新订阅仍在运行的聊天流。连接成功时先补发 RUN_STARTED 与当前轮已累积的助手文本快照，再实时转发后续增量直到 RUN_FINISHED 或 RUN_ERROR。断开本连接同样不会取消服务端运行。若运行已结束或不存在则返回 404，客户端改读 GET /api/conversation 权威历史。",
    auth: true, query: status.sessionStatusQuery, response: z.object({}).describe("SSE 流"),
    errorResponses: {
      400: { description: "非法 sessionId 或 runId 查询参数", schema: errorResponse },
      404: { description: "指定运行未在进行中或会话不存在", schema: errorResponse },
      503: { description: "服务正关闭", schema: errorResponse },
    },
    sse: {
      description: "AG-UI 事件流（text/event-stream，每帧 data: <JSON>）；先发已缓冲文本快照，再推实时增量",
      events: sseEvents,
    },
  },
  {
    operationId: "stopConversation",
    method: "post", path: "/api/conversation/stop", tag: "会话", summary: "停止指定运行",
    hint: "sessionId/runId 必须同时匹配当前轮；迟到 Stop 返回 false，不影响下一轮。不存在或正在删除的会话返回 {stopped:false}，不建立会话或工作区。",
    auth: true, request: stopRequestSchema, response: z.object({ stopped: z.boolean() }),
  },
];

export const runStatusEndpoints: EndpointSpec[] = [
  // ---- 执行记录与运行状态（只读查询）----
  {
    operationId: "listSessionRuns",
    method: "get", path: "/api/runs", tag: "执行记录", summary: "分页查询指定会话的运行记录及步骤时间线",
    hint:
      "只读分页查询指定 sessionId 的执行记录列表（按 startedAt 倒序，包含当前运行中与已持久化历史记录），" +
      "每条记录均带步骤时间线 steps（普通无工具问答为空数组）。合法但不存在的会话返回空数组，不建立会话或目录；" +
      "未声明、重复、非法参数或跨会话游标返回 400。",
    auth: true, query: status.runListQuery, response: status.runListResponse,
    errorResponses: {
      400: { description: "查询参数或游标非法", schema: errorResponse },
    },
  },
  {
    operationId: "getAgentStatus",
    method: "get", path: "/api/runs/status", tag: "执行记录", summary: "查询单个运行的最新状态与步骤",
    hint:
      "只读查询指定 (sessionId, runId) 的最新运行状态及步骤时间线 steps，包含运行结束后的最终终态；不调用模型、不建立会话、不创建目录。" +
      "响应为 {instanceId, status}：instanceId 标识产生该状态的服务实例，运行 revision 只在该实例内存内有效；" +
      "该 revision 与 GET /api/events 的 ready.sessionStatuses / session_status_updated 共用同一运行状态版本，" +
      "客户端按 revision 合并同一运行的状态，instanceId 变化后清空运行版本缓存。" +
      "sessionId 与 runId 都必填；缺失、重复或未声明参数返回 400，运行不存在或已被清理返回 404。",
    auth: true, query: status.sessionStatusQuery, response: status.sessionStatusResponse,
    errorResponses: {
      400: { description: "查询参数非法", schema: errorResponse },
      404: { description: "运行状态不存在或已被清理", schema: errorResponse },
    },
  },
];
