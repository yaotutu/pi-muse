import * as approval from "./approvals-contract.js";
import { z } from "zod";
import { errorResponse } from "../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../http/contracts/endpoint-spec.js";

export const approvalsEndpoints: EndpointSpec[] = [
  // ---- 审批 ----
  // 当前 pending 由 GET /api/events 的 ready/approval_pending 直接推送；HTTP 只负责历史读取与人的决定。
  {
    operationId: "listApprovals",
    method: "get", path: "/api/approvals", tag: "审批", summary: "读取已处理/失效审批摘要（分页，不含正文）",
    hint:
      "只返回已处理/失效审批的摘要，不含 preview 正文；当前 pending 不在此列表，由 GET /api/events 的 ready.pendingApprovals 与 approval_pending 事件同步。" +
      "按最近处理时间（resolvedAt）降序、同一时间按 id 降序；limit 默认 20、范围 1–100。" +
      "cursor 是上一页返回的不透明 base64url，原样回传即可；它绑定 status/sessionId 过滤，改变过滤后必须从第一页重新开始。结构非法、非规范编码或过滤不匹配返回 400。" +
      "严格校验：未声明参数、重复参数、非法 limit、非法游标一律 400。" +
      "分页不冻结：每次请求读取当前审批记录；历史与预览在登记后不可变，已处理/失效审批长期保留，不按时间或数量静默裁剪。" +
      "可按 status（approved/denied/expired/cancelled）、sessionId 过滤；pending 非法。execution=null 表示尚未观察到执行，不能当作成功。历史记录存在不代表授权仍有效；需要完整预览时读取 GET /api/approvals/:id。",
    auth: true, query: approval.approvalListQuery, response: approval.approvalPage,
    errorResponses: {
      400: { description: "查询参数或游标非法", schema: errorResponse },
    },
  },
  {
    operationId: "listPendingApprovals",
    method: "get", path: "/api/approvals/pending", tag: "审批", summary: "补充读取当前待审批完整预览",
    hint: "只读返回未过期 pending；主要同步来源仍是 SSE ready.pendingApprovals 与 approval_pending，不要求客户端轮询。读取不写入决定、不执行文件操作。execution 为 null，不从授权推断成功。",
    auth: true, response: approval.pendingApprovalsResponse,
  },
  {
    operationId: "getApproval",
    method: "get", path: "/api/approvals/:id", tag: "审批", summary: "读取单个审批完整视图（含不可变预览）",
    hint:
      "返回完整审批视图，包含 title、kind 与 preview 全文；预览在登记时固定，不读取当前文件替换，也不截断。" +
      "pending 与历史审批都可用同一路径读取；不存在返回 404。execution 字段始终存在，null 表示尚未观察到执行，不代表成功；已回报的执行结果独立于人的决定。" +
      "scope=workspace 表示唯一工作区；scope=skill 表示技能文本，path 形如 <技能名>/<文件>。" +
      "单项按 UTF-8 JSON 最大 1.5MB；所有 pending 累计最大 6MB 且最多 32 项；超限时服务端拒绝登记，不截断预览。",
    auth: true, response: approval.approvalView,
    errorResponses: {
      404: { description: "审批不存在", schema: errorResponse },
    },
  },
  {
    operationId: "decideApproval",
    method: "post", path: "/api/approvals/:id/decision", tag: "审批", summary: "审批写操作（approve/deny）",
    hint:
      "模型调用 write/edit/skills save 时工具挂起等此决定：approve 才落盘，deny 返回受控拒绝。" +
      "批准只代表授权执行预览中绑定的这一次操作，不代表执行成功；实际结果以 execution 与运行步骤为准。execution=null 表示尚未观察到执行。" +
      "只有 pending 状态可决定。相同决定的重复提交幂等返回 200 与原审批，revision 不变，不再次执行；" +
      "相反决定、已 expired 或 cancelled 返回 409，响应为 {error, approval: 当前完整审批视图}。" +
      "未知 id 返回 404，请求体非法返回 400，未鉴权由中间件返回 401。" +
      "expired 不是人的决定：status=expired、decidedAt=null，resolvedAt 记录失效时间；有效期由 expiresAt 决定（默认 24 小时），后台每秒对齐过期状态，不清理历史。" +
      "执行开始与回执各推进 revision 并推送 approval_updated，但不改 decidedAt/resolvedAt；running 遗留在重启后标记 unknown，不重跑。",
    auth: true, request: approval.approvalDecisionRequest, response: approval.approvalView,
    errorResponses: {
      400: { description: "决定请求体非法（只接受 approve/deny）", schema: errorResponse },
      404: { description: "审批不存在", schema: errorResponse },
      409: {
        description: "审批已处于其他终态或已过期；返回当前完整审批视图",
        schema: z.object({
          error: z.string().describe("受控冲突文案；不包含预览正文或服务端路径"),
          approval: approval.approvalView.describe("当前审批完整视图，供客户端按 (id, revision) 更新本地状态"),
        }),
      },
    },
  },
];
