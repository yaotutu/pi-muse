import { z } from "zod";
import type { Capability } from "./contract.js";

/** 模块登记时验证引用能只靠对象 ID 调用所属模块的详情接口。 */
export function collectBusinessReferenceReaders(modules: readonly Capability[]) {
  const readers = new Map<string, { moduleId: string; operationId: string; path: string; idParameter: string }>();
  for (const module of modules) {
    for (const { kind, readOperationId } of module.businessReferences ?? []) {
      const location = `src/modules/${module.id}/index.ts: businessReferences ${kind}`;
      const previous = readers.get(kind);
      if (previous) throw new Error(`${location}: duplicate kind already registered by ${previous.moduleId}`);

      const endpoints = module.http?.endpoints.filter((endpoint) => endpoint.operationId === readOperationId) ?? [];
      const [endpoint] = endpoints;
      if (!endpoint || endpoints.length !== 1)
        throw new Error(`${location}: ${readOperationId} must name one HTTP operation in the same module`);
      const pathParameters = endpoint.path.split("/").filter((segment) => segment.startsWith(":"));
      const [idParameter] = pathParameters;
      const query = endpoint.query && z.toJSONSchema(endpoint.query, { io: "input" });
      if (endpoint.method !== "get" || pathParameters.length !== 1 || !idParameter || !/^:[a-zA-Z]+$/.test(idParameter) ||
        endpoint.request || query?.required?.length || endpoint.sse ||
        (endpoint.successStatus ?? 200) !== 200 || (endpoint.responseContentType ?? "application/json") !== "application/json") {
        throw new Error(`${location}: ${readOperationId} must be a GET returning JSON 200 with one ID path parameter and no required query or body`);
      }

      readers.set(kind, {
        moduleId: module.id,
        operationId: readOperationId,
        path: endpoint.path,
        idParameter: idParameter.slice(1),
      });
    }
  }
  return readers;
}
