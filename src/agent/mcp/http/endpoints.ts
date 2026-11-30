import * as mcp from "./mcp-contract.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const assistantMcpEndpoints: EndpointSpec[] = [
  { operationId: "getAssistantMcp", method: "get", path: "/api/assistant/mcp", tag: "助手设置", summary: "读取主聊天的 MCP 独立选用开关", auth: true, response: mcp.mcpAssistantSelectionResponseSchema,
    hint: "只读，不新建文件。全局唯一列表在 DATA_DIR/mcp.json 声明；主聊天默认开启全局已启用的服务（defaultEnabled=true），可在此独立开关而不影响全局连接及其他子代理。" },
  { operationId: "saveAssistantMcp", method: "put", path: "/api/assistant/mcp", tag: "助手设置", summary: "保存主聊天的 MCP 独立选用开关", auth: true, request: mcp.mcpAssistantOverridesRequest, response: mcp.mcpAssistantSelectionResponseSchema,
    hint: "overrides 整份替换，未知 MCP 服务名返回 400 INVALID_INPUT。关闭某服务仅阻止主聊天下一轮对话加载该 MCP，不影响其全局在线状态与子代理使用权限。" },
  { operationId: "patchAssistantMcpServer", method: "patch", path: "/api/assistant/mcp/:name", tag: "助手设置", summary: "修改主聊天对单个 MCP 服务的选用开关", auth: true, request: mcp.mcpAssistantServerPatchRequest, response: mcp.mcpAssistantSelectionResponseSchema,
    errorResponses: { 400: mcp.mcpErrorResponses[400], 404: mcp.mcpErrorResponses[404] },
    hint: "原子更新指定服务的主聊天选用开关，不修改其他服务、全局连接或子代理权限。未知服务返回 404 NOT_FOUND。" },
];

export const mcpEndpoints: EndpointSpec[] = [
  // ---- 标准 MCP 服务管理 ----
  {
    operationId: "listMcpServers",
    method: "get", path: "/api/mcp/servers", tag: "MCP", summary: "列出已配置的 MCP 服务与连接状态",
    hint: "只读，不创建 mcp.json。返回服务状态、工具列表与配置摘要；env 与 headers 仅返回键名列表（envKeys/headerNames），绝不泄露敏感明文值。",
    auth: true, response: mcp.mcpListResponseSchema,
    errorResponses: { 500: mcp.mcpErrorResponses[500] },
  },
  {
    operationId: "getMcpServer",
    method: "get", path: "/api/mcp/servers/:name", tag: "MCP", summary: "查询单个 MCP 服务状态与工具",
    hint: "只读，不泄露 env/headers 明文值；服务不存在返回 404 NOT_FOUND。",
    auth: true, response: mcp.mcpServerResponseSchema,
    errorResponses: { 400: mcp.mcpErrorResponses[400], 404: mcp.mcpErrorResponses[404], 500: mcp.mcpErrorResponses[500] },
  },
  {
    operationId: "upsertMcpServer",
    method: "put", path: "/api/mcp/servers/:name", tag: "MCP", summary: "新增或替换一个标准 MCP 服务并持久化到 mcp.json",
    hint: "支持 stdio（command/args/env/cwd）与 Streamable HTTP（url/headers）。先校验输入与归一化命名空间冲突（- 与 _ 等价），持久化写入 DATA_DIR/mcp.json 后尝试连接。若连接失败仍保留配置并在 status=error 与 error 字段报告脱敏原因。暴露给主聊天模型直接执行，不触发二次审批；不暴露给普通子代理。",
    auth: true, request: mcp.mcpServerUpsertRequest, response: mcp.mcpServerResponseSchema,
    errorResponses: mcp.mcpErrorResponses,
  },
  {
    operationId: "patchMcpServer",
    method: "patch", path: "/api/mcp/servers/:name", tag: "MCP", summary: "修改 MCP 服务启停状态、说明或超时",
    hint: "只更新 enabled/description/timeout 并完整保留既有 command/args/env/cwd/url/headers；启用时建立连接，禁用时立即断开并保留配置。",
    auth: true, request: mcp.mcpServerPatchRequest, response: mcp.mcpServerResponseSchema,
    errorResponses: { 400: mcp.mcpErrorResponses[400], 404: mcp.mcpErrorResponses[404], 500: mcp.mcpErrorResponses[500] },
  },
  {
    operationId: "deleteMcpServer",
    method: "delete", path: "/api/mcp/servers/:name", tag: "MCP", summary: "删除一个 MCP 服务配置并断开连接",
    hint: "立即关闭对应子进程或 HTTP 连接并从 DATA_DIR/mcp.json 移除该条目；不存在返回 404 NOT_FOUND。",
    auth: true, response: mcp.mcpDeleteResponseSchema,
    errorResponses: { 400: mcp.mcpErrorResponses[400], 404: mcp.mcpErrorResponses[404], 500: mcp.mcpErrorResponses[500] },
  },
  {
    operationId: "reconnectMcpServer",
    method: "post", path: "/api/mcp/servers/:name/reconnect", tag: "MCP", summary: "手动重连指定 MCP 服务",
    hint: "关闭旧连接后重新握手与发现工具列表；若服务处于 disabled 状态则保持禁用不建连。",
    auth: true, response: mcp.mcpServerResponseSchema,
    errorResponses: { 400: mcp.mcpErrorResponses[400], 404: mcp.mcpErrorResponses[404], 500: mcp.mcpErrorResponses[500] },
  },
];
