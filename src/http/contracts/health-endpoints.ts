import { healthResponse } from "./schemas.js";
import type { EndpointSpec } from "./endpoint-spec.js";

export const healthEndpoints: EndpointSpec[] = [
  // ---- 基础 ----
  {
    operationId: "getHealth",
    method: "get", path: "/api/health", tag: "基础", summary: "健康检查",
    hint: "无需鉴权；探测服务存活状态、模型配置及权威本地时区（timeZone，如 Asia/Shanghai）。每日定时任务（daily at: HH:mm）以此时区为基准解释，客户端在同地区个人使用场景下无需做 UTC 转换。serviceVersion 为启动/构建时固定快照：version、commit、dirty、sourceHash、mode、builtAt；与 /openapi.json 的 x-service-version 及 /docs 一致。dirty=true 时不能只比较 commit，须核对 sourceHash；commit/dirty 无法核验时为 null。",
    auth: false, request: undefined, response: healthResponse,
  },
];
