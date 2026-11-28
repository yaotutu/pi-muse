import { sessionRequestSchema } from "./schemas.js";
import { sessionResponse } from "./schemas.js";
import type { EndpointSpec } from "../contracts/endpoint-spec.js";

export const authEndpoints: EndpointSpec[] = [
  {
    operationId: "createSession",
    method: "post", path: "/api/session", tag: "基础", summary: "登录换取 Bearer token",
    hint: "一切 /api/* 调用的第一步；回环部署无密钥时空 body 即可。",
    auth: false, request: sessionRequestSchema, response: sessionResponse,
  },
];
