import { saveInstructionsSchema, instructionsResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const assistantInstructionsEndpoints: EndpointSpec[] = [
  { operationId: "getAssistantInstructions", method: "get", path: "/api/assistant/instructions", tag: "助手设置", summary: "读取助手指令", auth: true, response: instructionsResponse, hint: "所有聊天会话共用 workspace/assistant/AGENTS.md 原文（缺失为空串）及顶部 YAML frontmatter `include:` 引用诊断 `includes`。支持引用同工作区内相对路径纯文本文件（模型注入前实时展开，问题引用不阻止保存或运行）。独立于短信领域偏好。" },
  { operationId: "saveAssistantInstructions", method: "put", path: "/api/assistant/instructions", tag: "助手设置", summary: "保存助手指令", auth: true, request: saveInstructionsSchema, response: instructionsResponse, hint: "整份替换并保留原文（含顶部 YAML frontmatter `include:`），返回原文与最新 `includes` 诊断；最后成功保存生效。所有聊天会话从下一轮重读并展开可用引用，不能扩大工具/路径/审批权限。" },
];
