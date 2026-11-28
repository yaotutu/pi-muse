import * as subagent from "./subagents-contract.js";
import { errorResponse } from "../../../http/contracts/schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const subagentsEndpoints: EndpointSpec[] = [
  // ---- 专职 Subagent 检视（只读）----
  {
    operationId: "listSubagents",
    method: "get", path: "/api/subagents", tag: "Subagents", summary: "列出服务端已注册的全部专职 Subagent 及其能力绑定",
    hint: "返回全仓统一注册中心内的所有专职 Subagent（如 sms、browser、habits、dream），包含各 Subagent 的触发入口（chat/background）、启用状态、纯函数执行策略、静态绑定的工具/技能/MCP 槽位以及各维度可编辑性元信息。",
    auth: true, response: subagent.subagentsListResponseSchema,
    errorResponses: {
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getSubagent",
    method: "get", path: "/api/subagents/:id", tag: "Subagents", summary: "查看单个专职 Subagent 的完整配置、提示词与能力详情",
    hint: "返回目标 Subagent 的完整详情，包括当前统一启停状态、内置系统提示词原文与来源路径、工具/技能/MCP 列表，以及关联工作区用户指令原文、include 诊断与已归纳习惯快照。",
    auth: true, response: subagent.subagentDetailResponseSchema,
    errorResponses: {
      400: { description: "非法 Subagent ID 格式", schema: errorResponse },
      404: { description: "Subagent 不存在", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "updateSubagent",
    method: "patch", path: "/api/subagents/:id", tag: "Subagents", summary: "统一开启或停用指定 Subagent",
    hint: "持久化更新指定 Subagent 的统一启停状态，同时控制对话路由与后台自动调度；除未启用浏览器能力时的 browser 外均支持切换。持久化于 DATA_DIR/state/subagent-settings.json，其中 sms 同步联动信息后台开关。",
    auth: true, request: subagent.subagentUpdateRequestSchema, response: subagent.subagentDetailResponseSchema,
    errorResponses: {
      400: { description: "非法 Subagent ID 或请求体", schema: errorResponse },
      404: { description: "Subagent 不存在", schema: errorResponse },
      409: { description: "目标 Subagent 当前底层能力不可用（如未启用浏览器）", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "getSubagentMcp",
    method: "get", path: "/api/subagents/:id/mcp", tag: "Subagents", summary: "查询专职 Subagent 的外部 MCP 选用状态",
    hint: "返回全局已声明的全部 MCP 服务列表及目标 Subagent 当前启用的服务名清单。所有全局 MCP 服务对 Subagent 默认关闭（defaultEnabled=false）；仅可从全局清单按需启用，不独立声明新服务。",
    auth: true, response: subagent.subagentMcpSelectionResponseSchema,
    errorResponses: {
      400: { description: "非法 Subagent ID", schema: errorResponse },
      404: { description: "Subagent 不存在", schema: errorResponse },
      500: { description: "Subagent MCP 配置损坏", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
  {
    operationId: "updateSubagentMcp",
    method: "put", path: "/api/subagents/:id/mcp", tag: "Subagents", summary: "保存专职 Subagent 的外部 MCP 选用白名单",
    hint: "替换指定聊天路由 Subagent 允许使用的全局 MCP 服务名列表（servers，默认空数组）。所有名称必须在全局 mcp.json 中已声明；仅聊天路由 Subagent（如 sms/browser）支持绑定外部 MCP，纯后台结构化 Subagent（habits/dream）返回 400 INVALID_INPUT。持久化保存于 DATA_DIR/state/subagent-mcp-overrides.json。",
    auth: true, request: subagent.subagentMcpUpdateRequestSchema, response: subagent.subagentMcpSelectionResponseSchema,
    errorResponses: {
      400: { description: "非法 Subagent ID、不支持绑定 MCP 或包含未声明的服务名", schema: errorResponse },
      404: { description: "Subagent 不存在", schema: errorResponse },
      500: { description: "MCP 或 Subagent 配置损坏", schema: errorResponse },
      503: { description: "服务正在关闭", schema: errorResponse },
    },
  },
];
