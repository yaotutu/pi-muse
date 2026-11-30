import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { registeredToolNames } from "../agent/tools/index.js";

/**
 * 配置文件是唯一的外部配置来源：常规设置和密钥都直接写在 JSON 中。
 * 借鉴 nanobot 的 config.json 模式，但不做环境变量覆盖或 ${ENV} 插值，
 * 让"改哪个文件会生效"保持一条直线，也避免测试和部署出现两套来源。
 *
 * 数值/布尔默认值统一在各子 schema 的 .default() 声明；createConfig 用
 * 父级 .prefault({}) 触发嵌套解析，默认值只写一处，范围错误由 refine 给出。
 */
const toolPresentationMode = z.enum(["hidden", "summary"]);
const positiveInt = (max: number, fallback: number) =>
  z
    .number()
    .int()
    .refine((v) => v >= 1 && v <= max, `must be a positive integer <= ${max}`)
    .default(fallback);

const serverSchema = z.object({
  host: z.string().optional(),
  // 避开 nanobot(7890) / Vite(5173) 等常见默认端口；端口被占用时启动失败，不自动换端口。
  port: positiveInt(65535, 12330),
  accessKey: z.string().optional(),
  allowedOrigins: z.array(z.string()).optional(),
}).strict();
const modelSchema = z.object({
  baseUrl: z.string().optional(),
  id: z.string().optional(),
  apiKey: z.string().optional(),
  contextWindow: positiveInt(10_000_000, 128_000),
  maxTokens: positiveInt(1_000_000, 16_384),
}).strict();
const runtimeSchema = z.object({
  dataDir: z.string().optional(),
  runTimeoutMs: positiveInt(3_600_000, 600_000),
  schedulerIntervalMs: positiveInt(3_600_000, 30_000),
}).strict();
const webSearchProvider = z.enum([
  "auto",
  "duckduckgo",
  "brave",
  "tavily",
  "searxng",
  "jina",
]);
const webSearchSchema = z.object({
  provider: webSearchProvider.default("auto"),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
}).strict();
const webFetchSchema = z.object({
  useJinaReader: z.boolean().default(true),
  jinaApiKey: z.string().optional(),
}).strict();
const webSchema = z.object({
  enabled: z.boolean().default(true),
  timeoutMs: positiveInt(60_000, 30_000),
  maxResponseBytes: positiveInt(10_000_000, 2_000_000),
  maxContentChars: positiveInt(200_000, 50_000),
  searchResults: positiveInt(10, 5),
  userAgent: z.string().optional(),
  // 默认拒绝回环/私网目标；本机联调时显式打开。
  allowPrivateTargets: z.boolean().default(false),
  proxy: z.string().optional(),
  search: webSearchSchema.prefault({}),
  fetch: webFetchSchema.prefault({}),
}).strict();
const weatherSchema = z.object({
  enabled: z.boolean().default(true),
  defaultCity: z.string().optional(),
}).strict();
// 写文件默认开启（每次执行都需人工审批）；审批等待默认 24 小时超时（上限 7 天）。
const writableSchema = z.object({
  enabled: z.boolean().default(true),
  actionTimeoutMs: positiveInt(604_800_000, 86_400_000),
}).strict();
const browserSchema = z.object({
  enabled: z.boolean().default(true),
  // 附着模式（唯一模式）：指向外部以普通方式启动、带远程调试端口的真实 Chrome
  // （如 http://127.0.0.1:9222，可用 scripts/attach-browser-chrome.sh 拉起）。
  // 服务端不再自行拉起浏览器；未设置时浏览器工具与操控页返回 BROWSER_UNAVAILABLE。
  cdpUrl: z.string().optional(),
  // 可选固定操控页启动凭据（如 "redhat"）：/browser/launch?ticket=<值> 可重复使用、永不过期，
  // 适合把启动链接固定在书签或多台设备；与一次性 viewer ticket 并存。局域网便利凭据，勿用于公网。
  viewerTicket: z.string().optional(),
  allowPrivateTargets: z.boolean().default(false),
  timeoutMs: positiveInt(120_000, 30_000),
}).strict();
const presentationSchema = z.object({
  default: toolPresentationMode.optional(),
  overrides: z.record(z.string(), toolPresentationMode).optional(),
}).strict();
// 模型调用全量追踪：默认开启；关闭时不建回环记录代理、不写任何 trace 文件。
// 总量上限默认 1GiB，下限 16MiB 防止误配成过小值把历史清空。
const tracesSchema = z.object({
  enabled: z.boolean().default(true),
  maxTotalBytes: z.number().int()
    .refine((v) => v >= 16_777_216, "must be an integer >= 16777216 (16MiB)")
    .default(1_073_741_824),
}).strict();

const configFileSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  server: serverSchema.prefault({}),
  model: modelSchema.prefault({}),
  runtime: runtimeSchema.prefault({}),
  traces: tracesSchema.prefault({}),
  tools: z.object({
    web: webSchema.prefault({}),
    weather: weatherSchema.prefault({}),
    writable: writableSchema.prefault({}),
    browser: browserSchema.prefault({}),
    presentation: presentationSchema.prefault({}),
  }).strict().prefault({}),
}).strict();

export type ConfigFileInput = z.input<typeof configFileSchema>;

const defaultConfigFile = ".pi-muse/config.json";
const defaultUserAgent =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_2) AppleWebKit/537.36";

const parseConfigFile = (value: unknown, path: string) => {
  const parsed = configFileSchema.safeParse(value);
  if (!parsed.success) {
    // 只输出字段路径和校验信息，不透出 zod 的 received 值，避免误填密钥时泄露。
    const issue = parsed.error.issues[0];
    const location = issue?.path.length ? ` at ${issue.path.join(".")}` : "";
    const message = issue?.message ?? "unknown schema error";
    throw new Error(`Invalid config file ${path}${location}: ${message}`);
  }
  return parsed.data;
};

const text = (value: string | undefined) => value?.trim();

/**
 * 从已解析的 JSON 对象创建运行时配置。mock 和测试使用这个入口构造隔离实例；
 * 正式入口仍必须通过 loadConfig() 读取磁盘文件，不接受环境变量替代。
 */
export const createConfig = (
  value: unknown,
  options: { configFile?: string } = {},
) => {
  const configFile = resolve(options.configFile ?? defaultConfigFile);
  const file = parseConfigFile(value, configFile);

  const host = text(file.server.host) || "0.0.0.0";
  const accessKey = text(file.server.accessKey) || undefined;
  // 默认监听全部网卡便于局域网访问；无访问密钥时打印警告而非阻断启动，
  // 让本地个人助手场景可以零配置跑通。生产部署应自行在 config.json 设置 server.accessKey。
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && !accessKey)
    console.warn(
      `[pi-muse] server.host=${host} is non-loopback but server.accessKey is empty; ` +
        "any device on the LAN can call this server. Set server.accessKey in config.json to require a token.",
    );

  const baseUrl = (text(file.model.baseUrl) || "").replace(/\/+$/, "");
  const modelId = text(file.model.id);
  if (Boolean(baseUrl) !== Boolean(modelId))
    throw new Error("Set model.baseUrl and model.id together");
  if (baseUrl) {
    const url = new URL(baseUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error(
        "model.baseUrl must be an HTTP(S) URL without credentials, query or fragment",
      );
  }

  const { maxTokens, contextWindow } = file.model;
  if (maxTokens >= contextWindow)
    throw new Error("model.maxTokens must be smaller than model.contextWindow");

  const dataDir = text(file.runtime.dataDir)
    ? resolve(dirname(configFile), text(file.runtime.dataDir)!)
    : dirname(configFile);

  const weather = {
    enabled: file.tools.weather.enabled,
    defaultCity: text(file.tools.weather.defaultCity) || undefined,
  };
  const proxyRaw = text(file.tools.web.proxy) || undefined;
  let proxy: string | undefined;
  if (proxyRaw) {
    let parsedProxy: URL;
    try {
      parsedProxy = new URL(proxyRaw);
    } catch {
      throw new Error("tools.web.proxy must be an HTTP or HTTPS URL");
    }
    if (!["http:", "https:"].includes(parsedProxy.protocol) || parsedProxy.search || parsedProxy.hash) {
      throw new Error("tools.web.proxy must be an HTTP or HTTPS URL without query or fragment");
    }
    proxy = proxyRaw;
  }
  const searchApiKey = text(file.tools.web.search.apiKey) || undefined;
  const searchBaseUrlRaw = text(file.tools.web.search.baseUrl) || undefined;
  let searchBaseUrl: string | undefined;
  if (searchBaseUrlRaw) {
    let parsedSearchUrl: URL;
    try {
      parsedSearchUrl = new URL(searchBaseUrlRaw);
    } catch {
      throw new Error("tools.web.search.baseUrl must be an HTTP(S) URL without credentials, query or fragment");
    }
    if (
      !["http:", "https:"].includes(parsedSearchUrl.protocol) ||
      parsedSearchUrl.username ||
      parsedSearchUrl.password ||
      parsedSearchUrl.search ||
      parsedSearchUrl.hash
    ) {
      throw new Error("tools.web.search.baseUrl must be an HTTP(S) URL without credentials, query or fragment");
    }
    searchBaseUrl = searchBaseUrlRaw.replace(/\/+$/, "");
  }
  const searchProvider = file.tools.web.search.provider;
  if ((searchProvider === "brave" || searchProvider === "tavily") && !searchApiKey) {
    throw new Error(`tools.web.search.apiKey is required for provider ${searchProvider}`);
  }
  if (searchProvider === "searxng" && !searchBaseUrl) {
    throw new Error("tools.web.search.baseUrl is required for provider searxng");
  }
  const jinaApiKey = text(file.tools.web.fetch.jinaApiKey) || undefined;
  const web = {
    ...file.tools.web,
    userAgent: text(file.tools.web.userAgent) || defaultUserAgent,
    proxy,
    search: {
      provider: searchProvider,
      apiKey: searchApiKey,
      baseUrl: searchBaseUrl,
    },
    fetch: {
      useJinaReader: file.tools.web.fetch.useJinaReader,
      jinaApiKey,
    },
  };

  // 工作区 write/edit 直接落盘（不走阻塞审批）；actionTimeoutMs 供需要确认的外部/技能审批使用。
  const writable = file.tools.writable;
  const cdpUrl = text(file.tools.browser.cdpUrl) || undefined;
  if (cdpUrl) {
    let parsedCdp: URL;
    try {
      parsedCdp = new URL(cdpUrl);
    } catch {
      throw new Error("tools.browser.cdpUrl must be an HTTP(S)/WS(S) URL without credentials");
    }
    if (
      !["http:", "https:", "ws:", "wss:"].includes(parsedCdp.protocol) ||
      parsedCdp.username ||
      parsedCdp.password
    ) {
      throw new Error("tools.browser.cdpUrl must be an HTTP(S)/WS(S) URL without credentials");
    }
  }
  const browser = {
    enabled: file.tools.browser.enabled,
    cdpUrl,
    viewerTicket: text(file.tools.browser.viewerTicket) || undefined,
    allowPrivateTargets: file.tools.browser.allowPrivateTargets,
    timeoutMs: file.tools.browser.timeoutMs,
  };
  const presentation = {
    default: file.tools.presentation?.default ?? "hidden",
    overrides: file.tools.presentation?.overrides ?? {},
  } as const;
  const traces = file.traces;
  const unknownPresentationTool = Object.keys(presentation.overrides).find(
    (name) => !registeredToolNames.includes(name),
  );
  if (unknownPresentationTool)
    throw new Error(`Unknown tools.presentation.overrides tool: ${unknownPresentationTool}`);

  return {
    host,
    accessKey,
    baseUrl: baseUrl || undefined,
    modelId,
    maxTokens,
    contextWindow,
    port: file.server.port,
    apiKey: text(file.model.apiKey),
    dataDir,
    runTimeoutMs: file.runtime.runTimeoutMs,
    schedulerIntervalMs: file.runtime.schedulerIntervalMs,
    allowedOrigins: (file.server.allowedOrigins ?? [
      "http://localhost:15173",
      "http://127.0.0.1:15173",
      // 局域网设备（手机、其他电脑）从本机 IP 访问 Web 时常见的 origin。
      "http://localhost:12330",
      "http://127.0.0.1:12330",
    ])
      .map((origin) => origin.trim())
      .filter(Boolean),
    configured: Boolean(baseUrl && modelId),
    traces,
    web,
    weather,
    writable,
    browser,
    presentation,
  };
};

/** 正式入口读取必需配置文件；不存在、损坏或字段非法都直接启动失败。 */
export const loadConfig = (configFile: string = defaultConfigFile): Config => {
  const path = resolve(configFile);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(`Config file not found: ${path}`);
    if (error instanceof SyntaxError)
      throw new Error(`Invalid JSON in config file ${path}`);
    throw error;
  }
  return createConfig(value, { configFile: path });
};
export type Config = ReturnType<typeof createConfig>;
