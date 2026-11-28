import { memoriesQuerySchema, createMemorySchema, updateMemorySchema, memoriesResponse, memoryItem, deleteMemoryResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const memoriesEndpoints: EndpointSpec[] = [
  // ---- 长期记忆（Memories）----
  {
    operationId: "listMemories",
    method: "get", path: "/api/memories", tag: "记忆", summary: "查询或检索长期记忆列表",
    hint: "独立读取 memory.json 中的长期记忆，不依赖工作区大汇总且不广播 SSE。记忆现作为沉淀库按需检索，不再全量拼入每轮 system prompt；可选传入 q（按关键词忽略大小写子串匹配）、limit 及 sort/order（默认按 updatedAt 倒序），省略 q 时返回全部条目。未声明或重复查询参数返回 400。",
    auth: true, query: memoriesQuerySchema, response: memoriesResponse,
  },
  {
    operationId: "getMemory",
    method: "get", path: "/api/memories/:id", tag: "记忆", summary: "读取单条记忆详情",
    hint: "读取指定 ID 的长期记忆条目；条目不存在返回 404。",
    auth: true, response: memoryItem,
  },
  {
    operationId: "createMemory",
    method: "post", path: "/api/memories", tag: "记忆", summary: "新增记忆",
    hint: "显式新增一条长期记忆；上限 500 条，满额时返回 409 拒绝写入，绝不静默丢弃旧条目。",
    auth: true, request: createMemorySchema, response: memoryItem,
  },
  {
    operationId: "updateMemory",
    method: "patch", path: "/api/memories/:id", tag: "记忆", summary: "修改记忆内容",
    hint: "修改指定 ID 记忆的文本内容，自动更新 updatedAt 时间戳；条目不存在返回 404。",
    auth: true, request: updateMemorySchema, response: memoryItem,
  },
  {
    operationId: "deleteMemory",
    method: "delete", path: "/api/memories/:id", tag: "记忆", summary: "删除记忆",
    hint: "按条目 ID 精确删除；条目不存在返回 404。",
    auth: true, response: deleteMemoryResponse,
  },
];
