import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Hono } from "hono";
import type { BuiltinSubagentsDeps } from "../agent/subagents/catalog.js";
import type { SubagentRegistration } from "../agent/subagents/domain/types.js";
import type { ToolDependencies } from "../agent/tools/index.js";
import type { HttpDependencies } from "../bootstrap/types.js";
import type { EndpointSpec } from "../http/contracts/endpoint-spec.js";
import type { SqliteModule } from "../storage/sqlite-modules.js";

export type CapabilityBackground = { start: () => void; close: () => Promise<void> };

type CapabilityHttp = {
  routes: (dependencies: HttpDependencies) => readonly { prefix: string; app: Hono }[];
  endpoints: readonly EndpointSpec[];
};

type BusinessReferenceDeclaration = { kind: string; readOperationId: string };

export type Capability = {
  id: string;
  // 各模块的工厂参数由宿主显式传入，保留每个工厂的精确签名。
  createService: (...args: never[]) => object;
  optional?: true;
  tools?: {
    names: readonly [string, ...string[]];
    order?: number;
    create: (dependencies: ToolDependencies) => readonly ToolDefinition[];
    promptPath?: string;
    skill?: { name: string; directory: string };
  };
  subagent?: (dependencies: BuiltinSubagentsDeps) => SubagentRegistration;
  sqlite?: { database?: "private"; schema: SqliteModule; createRepository: (...args: never[]) => object };
  background?: (...args: never[]) => CapabilityBackground;
} & (
  | { http?: CapabilityHttp; businessReferences?: never }
  | { http: CapabilityHttp; businessReferences: readonly BusinessReferenceDeclaration[] }
);
