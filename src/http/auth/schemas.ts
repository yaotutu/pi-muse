import { z } from "zod";

export const sessionRequestSchema = z.object({
  accessKey: z.string().max(512).optional().describe("服务端配置了访问密钥时必填；回环默认部署可不填"),
});

export const sessionResponse = z.object({
  token: z.string().describe(
    "Bearer token，后续所有 /api/* 请求放 Authorization 头。长期有效：服务重启仍可用，仅当 config.json 的 accessKey 变更/清除后旧 token 才会被拒绝。",
  ),
  mode: z.literal("live"),
});
