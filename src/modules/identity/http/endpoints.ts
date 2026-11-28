import { identitySchema, identitySnapshot, identityView } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const identitySnapshotEndpoints: EndpointSpec[] = [
  // ---- 工作区快照 ----
  {
    operationId: "getSessionSnapshot",
    method: "get", path: "/api/identity", tag: "快照", summary: "全量工作区快照",
    hint:
      "工作台首屏读取身份设置；定时任务已迁移至独立 /api/jobs 接口，网页监控已迁移至独立 /api/monitors 接口，长期记忆已迁移至独立 /api/memories 接口，长期目标已迁移至独立 /api/goals 接口，快照中不再包含 tasks、monitors、memories 与 goals 字段。不提供 POST /api/agent/tasks 创建入口；旧调用按未知 API 返回501。" +
      "subagent 是主模型的一次工具调用，不会产生任务记录，结果回到来源聊天；旧 tasks.json 不读取或执行。" +
      "审批横幅由 GET /api/events 的 ready.pendingApprovals 与 approval_pending 事件同步，不在此快照中；旧审批列表接口已下线。",
    auth: true, response: identitySnapshot,
  },
];

export const identitySettingsEndpoints: EndpointSpec[] = [
  {
    operationId: "saveIdentity",
    method: "post", path: "/api/identity", tag: "人设", summary: "保存身份设置（名字/语气）",
    hint: "保存助手的全局展示身份设置，包括名字（name，注入每轮对话 prompt）、语气风格（tone: warm/concise/thoughtful）、头像标识（avatar）及是否在聊天中显示状态更新（showChatUpdates）。保存后立即生效并同步更新 GET /api/identity 快照。",
    auth: true, request: identitySchema, response: identityView,
  },
];
