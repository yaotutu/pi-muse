import type { z } from "zod";

export type SseSpec = {
  /** 流描述（写入 OpenAPI 200 描述） */
  description: string;
  /**
   * 事件名 → 数据 schema。每端点显式绑定，不复用全表。
   * 与聊天 SSE 不同的命名空间必须各自一份 events map，避免事件契约混入。
   */
  events: Readonly<Record<string, z.ZodType>>;
};

export type EndpointSpec = {
  operationId?: string;
  method: "get" | "post" | "put" | "patch" | "delete";
  /** 路径模板，路径参数用 :name（生成时转 {name}） */
  path: string;
  tag: string;
  summary: string;
  /** 客户端正确接入所需的行为说明，同时生成 operation.description 与 x-agent-hint。 */
  hint?: string;
  auth: boolean;
  /** 请求体 schema（生成 io=input 的 JSON Schema） */
  request?: z.ZodType;
  /** 查询参数 schema（单对象，字段即参数） */
  query?: z.ZodType;
  /** 200 响应 schema（生成 io=output；契约测试对真实响应 safeParse） */
  response: z.ZodType;
  /** 非 JSON 响应；默认 application/json */
  responseContentType?: "application/json" | "text/html" | "image/png" | "application/vnd.android.package-archive";
  /**
   * 200 响应头声明（名称 → 说明）。缓存策略、摘要等响应头语义由端点自己声明，
   * 生成器不按媒体类型猜测；schema 一律为 string。
   */
  responseHeaders?: Readonly<Record<string, string>>;
  /**
   * 成功响应为非 200 状态码（如 303 重定向）：生成器用该状态码替代默认 200，
   * response schema 仍描述响应形态（重定向目标说明）。
   */
  successStatus?: number;
  /**
   * 业务错误响应（如 409 冲突携带当前审批视图）。
   * 键为 HTTP 状态码；未登记的 4xx 仍由生成器补通用 {error} 形状。
   */
  errorResponses?: Readonly<Record<number, { description: string; schema: z.ZodType }>>;
  /**
   * 响应为 SSE 流时不生成 JSON schema，改挂 x-sse-events 事件契约。
   * 每端点显式提供 events map：聊天 SSE 绑定 sseEvents；工作区通知流绑定 workspaceEvents；
   * 互不复用，确保 OpenAPI 文档与生成器按各自事件命名空间渲染。
   */
  sse?: SseSpec;
};
