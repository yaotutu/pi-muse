import { capability as agenda } from "./agenda/index.js";
import { capability as browser } from "./browser/index.js";
import { capability as companions } from "./companions/index.js";
import { capability as dream } from "./dream/index.js";
import { capability as health } from "./health/index.js";
import { capability as habits } from "./habits/index.js";
import { capability as identity } from "./identity/index.js";
import { capability as information } from "./information/index.js";
import { capability as jobs } from "./jobs/index.js";
import { capability as memory } from "./memory/index.js";
import { capability as weather } from "./weather/index.js";
import { capability as web } from "./web/index.js";
import type { Capability, CapabilityBackground } from "./contract.js";
import { collectBusinessReferenceReaders } from "./business-references.js";

/** 新能力只登记一次。宿主从这里取得 HTTP、模型工具、Skill、角色和迁移入口。 */
export const capabilities = {
  memory, jobs, weather, web, information, browser,
  companions, habits, dream, identity, agenda, health,
} as const;

export const capabilityList: readonly Capability[] = Object.values(capabilities);

type Catalog = typeof capabilities;
type ReferenceProvider = Extract<Catalog[keyof Catalog], { businessReferences: readonly unknown[] }>;
export type BusinessReferenceKind = ReferenceProvider["businessReferences"][number]["kind"];
export const businessReferenceReaders = collectBusinessReferenceReaders(capabilityList);
export const supportsBusinessReference = (kind: string) => businessReferenceReaders.has(kind);
export type CapabilityBackgrounds = {
  [Id in keyof Catalog as Catalog[Id] extends { background: Capability["background"] } ? Id : never]: CapabilityBackground;
};

export type CapabilityServices = {
  [Id in keyof Catalog]: ReturnType<Catalog[Id]["createService"]> |
    (Catalog[Id] extends { optional: true } ? undefined : never);
};
