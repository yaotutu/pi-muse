import { capabilityList } from "../modules/catalog.js";
import { createAndroidUpdateRoutes } from "../releases/http/android-updates.js";
import { CompanionError } from "../modules/companions/domain/types.js";
import { UnknownSkillError } from "../agent/skills/domain/service.js";
import { SessionError } from "../conversation/sessions/types.js";
import { createAssistantInstructionRoutes } from "../agent/instructions/http/assistant.js";
import { createAssistantSkillRoutes } from "../agent/skills/http/assistant.js";
import { createAssistantMcpRoutes } from "../agent/mcp/http/assistant.js";
import { createSessionRoutes } from "../conversation/http/sessions.js";
import { ConversationError } from "../conversation/domain/errors.js";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { HttpDependencies } from "../bootstrap/types.js";
import { createApprovalsRoutes } from "../approvals/http/approvals.js";
import { createNotificationRoutes } from "../notifications/http/notifications.js";
import { createConversationRoutes } from "../conversation/http/conversation.js";
import { createSessionStatusRoutes } from "../conversation/http/session-status.js";
import { createProfileRoutes } from "../workspace/http/profile.js";
import { createWorkspaceFileRoutes } from "../workspace/http/workspace-files.js";
import { sessionRequestSchema } from "./auth/schemas.js";
import { buildOpenApiDocument } from "./openapi.js";
import { createAgUiRoutes } from "../conversation/ag-ui/routes.js";
import { createMessageRoutes } from "../conversation/http/messages.js";
import { createSubagentRoutes } from "../agent/subagents/http/subagents.js";
import { createMcpRoutes } from "../agent/mcp/http/mcp.js";
import { McpError } from "../agent/mcp/domain/types.js";
import { createWorkspaceEventRoutes } from "../workspace/http/events.js";
import { createTracesRoutes } from "../agent/traces/http/traces.js";
import { serviceVersion } from "../bootstrap/service-version.js";

const readCookie = (header: string | undefined, name: string): string | undefined => {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
};

// 浏览器默认请求 /favicon.ico；用内联 SVG 企鹅图标避免控制台出现无意义的 404。
const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1c1917"/><ellipse cx="16" cy="18" rx="9" ry="11" fill="#f5f5f4"/><ellipse cx="16" cy="20" rx="6" ry="8" fill="#ffffff"/><circle cx="13" cy="11" r="1.8" fill="#1c1917"/><circle cx="19" cy="11" r="1.8" fill="#1c1917"/><path d="M16 15l-2.4 3.4h4.8z" fill="#f59e0b"/></svg>`;

// 只挂载 HTTP/协议适配：使用已组装的服务，不创建 store，也不启动或关闭调度器。
export async function createHttpApp(dependencies: HttpDependencies) {
  const { config, auth, conversationHub } = dependencies;
  const version = await serviceVersion;
  const runtimeRoutes = createAgUiRoutes(conversationHub, dependencies.presentation, dependencies.scheduledRuns.stop);
  const app = new Hono();
  app.use("*", async (c, next) => {
    if (dependencies.lifecycle?.isClosing()) return c.json({ error: "Service is closing" }, 503);
    const leave = dependencies.lifecycle?.enter();
    try { await next(); } finally { leave?.(); }
  });
  // CORS 整体放行：所有 origin 都接受，浏览器侧鉴权由 Authorization 头 + accessKey 中间件承担，
  // 不在 origin 上做策略。origin 函数对每个请求回显具体 Origin（无 Origin 时回显 "*"），
  // 这样浏览器拿到的是它自己发的值而不是字面量 "*"，对跨域请求兼容性更好。
  app.use(
    "*",
    cors({
      origin: (origin) => origin ?? "*",
      allowHeaders: ["Authorization", "Content-Type"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );
  app.use(
    "*",
    async (c, next) => {
      // 聊天附件路由有自己的 12MiB 上限；浏览器上传只对精确 POST 路径放宽，
      // 且 schema 与 feature 仍会分别约束单文件、文件数和 8MiB 原始字节总量。
      if (c.req.method === "PUT" && /^\/api\/companions\/[^/]+\/assets\/[^/]+$/.test(c.req.path)) {
        return bodyLimit({
          maxSize: 2 * 1024 * 1024,
          onError: (context) => context.json({ error: "Companion upload request body exceeds 2 MiB", code: "REQUEST_TOO_LARGE" }, 413),
        })(c, next);
      }
      if (c.req.method === "POST" && c.req.path === "/api/conversation/run") return next();
      if (c.req.method === "POST" && /^\/api\/browser\/uploads\/[^/]+$/.test(c.req.path)) {
        return bodyLimit({
          maxSize: 12 * 1024 * 1024,
          onError: (context) => context.json(
            { error: "Browser upload request body exceeds 12 MiB", code: "REQUEST_TOO_LARGE" },
            413,
          ),
        })(c, next);
      }
      return bodyLimit({
        maxSize: 1_048_576,
        onError: (c) => c.json({ error: "Request body exceeds 1 MiB" }, 413),
      })(c, next);
    },
  );
  app.onError((error, c) => {
    if (error instanceof CompanionError) return c.json({ error: error.message, code: error.code }, error.status);
    if (error instanceof McpError) return c.json({ error: error.message, code: error.code }, error.status);
    if (error instanceof UnknownSkillError) return c.json({ error: error.message, code: "UNKNOWN_SKILL" }, 400);
    if (error instanceof SessionError) return c.json({ error: error.message, code: error.code }, error.status);
    if (error instanceof ConversationError && error.code === "SESSION_NOT_FOUND")
      return c.json({ error: error.message, code: error.code }, 404);
    if (error instanceof ConversationError && error.code === "UNSUPPORTED_SESSION")
      return c.json({ error: error.message, code: error.code }, 400);
    if (error instanceof ConversationError && error.code === "SESSION_DELETING")
      return c.json({ error: error.message, code: error.code }, 409);
    if (error instanceof ConversationError && error.code === "SHUTDOWN")
      return c.json({ error: error.message, code: error.code }, 503);
    return c.json({ error: "Internal server error" }, 500);
  });
  // ---- API 文档（自动生成，免鉴权）----
  app.get("/openapi.json", (c) => c.json(buildOpenApiDocument(version)));
  app.get("/docs", (c) => c.html(docsPage));
  // 浏览器会自动请求 /favicon.ico；用内联 SVG 响应避免控制台出现无意义的 404。
  app.get("/favicon.ico", (c) =>
    c.body(FAVICON_SVG, 200, {
      "content-type": "image/svg+xml",
      "cache-control": "public, max-age=86400",
    }),
  );
  app.get("/scalar.js", async (c) => {
    const file = await readScalarStandalone();
    return file
      ? c.body(file, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" })
      : c.text("Scalar bundle not installed; run pnpm install", 404);
  });

  app.route("/updates/android", createAndroidUpdateRoutes(dependencies.androidUpdates));

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      backend: "pi",
      configured: config.configured,
      serviceVersion: version,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  );
  app.post("/api/session", async (c) => {
    const input = sessionRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!input.success)
      return c.json({ error: "Invalid session request" }, 400);
    const token = auth.login(input.data.accessKey);
    return token
      ? c.json({ token, mode: "live" })
      : c.json({ error: "Workspace access key is required or invalid" }, 401);
  });
  app.use("/api/*", async (c, next) => {
    const isBrowserApi =
      c.req.path.startsWith("/api/browser/") &&
      c.req.path !== "/api/browser/viewer-ticket";
    const browserCookie = isBrowserApi
      ? readCookie(c.req.header("Cookie"), "pi_muse_browser")
      : undefined;
    if (
      !auth.authorized(c.req.header("Authorization")) &&
      !(browserCookie && dependencies.browser?.hasViewerSession(browserCookie))
    )
      return c.json({ error: "Unauthorized: open a new session" }, 401);
    await next();
  });
  // 先鉴权，再挂载业务/运行协议，最后处理未知 API；顺序是现有安全边界。
  app.route("/", createWorkspaceEventRoutes(dependencies.workspaceEvents));
  app.route("/", createNotificationRoutes(dependencies.notifications));
  for (const { http } of capabilityList) {
    for (const route of http?.routes(dependencies) ?? []) app.route(route.prefix, route.app);
  }
  app.route("/api/sessions", createMessageRoutes(dependencies));
  app.route("/api/sessions", createSessionRoutes(dependencies));
  app.route("/api/assistant", createAssistantInstructionRoutes(dependencies.layout));
  app.route("/api/assistant", createAssistantSkillRoutes(dependencies.skills));
  app.route("/api/assistant", createAssistantMcpRoutes(dependencies.mcp));
  app.route("/api/subagents", createSubagentRoutes(dependencies));
  app.route("/api/mcp", createMcpRoutes(dependencies));
  app.route("/", createTracesRoutes(dependencies));
  app.route("/", createSessionStatusRoutes(dependencies));
  app.route("/", createApprovalsRoutes(dependencies));
  app.route("/", createConversationRoutes(dependencies));
  app.route("/", createProfileRoutes(dependencies));
  app.route("/", createWorkspaceFileRoutes(dependencies));
  app.route("/", runtimeRoutes);
  app.all("/api/*", (c) =>
    c.json(
      {
        error:
          "This feature is not implemented",
      },
      404,
    ),
  );
  app.notFound((c) => c.json({ error: "Not found" }, 404));
  return app;
}

// ---------------------------------------------------------------------------
// Scalar 文档页：本地 bundle 优先，加载失败自动回退 CDN（离线安装也可见）。
// ---------------------------------------------------------------------------
const docsPage = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="/favicon.ico" />
    <title>pi-muse API 文档</title>
  </head>
  <body>
    <div id="app"></div>
    <script>
      (function () {
        var boot = function () {
          Scalar.createApiReference('#app', { url: '/openapi.json' });
        };
        var local = document.createElement('script');
        local.src = '/scalar.js';
        local.onload = boot;
        local.onerror = function () {
          var cdn = document.createElement('script');
          cdn.src = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference';
          cdn.onload = boot;
          document.head.appendChild(cdn);
        };
        document.head.appendChild(local);
      })();
    </script>
  </body>
</html>`;

import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const readScalarStandalone = async (): Promise<string | undefined> => {
  // exports 映射不含 package.json；从主入口（dist/index.js）反推包根再拼浏览器构建。
  try {
    const entry = require.resolve("@scalar/api-reference");
    return await readFile(join(dirname(entry), "browser", "standalone.js"), "utf8");
  } catch {
    return undefined;
  }
};
