import { z } from "zod";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";
import { profileSchema, profilePatchSchema, recordSchema, recordCreateSchema, versionedRecordPatchSchema,
  recordListQuery, recordListSchema } from "./health-contract.js";

const parent = { tag: "健康记录", auth: true } as const;
const profile = "/api/health/profile";
const records = "/api/health/records";
const record = `${records}/:id`;
const invalid = { 400: { description: "无效的健康请求或关联", schema: z.object({ error: z.string(), code: z.literal("INVALID_REQUEST") }) } };
const notFound = { 404: { description: "记录不存在", schema: z.object({ error: z.string(), code: z.literal("HEALTH_RECORD_NOT_FOUND") }) } };
const conflict = { 409: { description: "记录版本已变化", schema: z.object({ error: z.string(), code: z.literal("HEALTH_RECORD_CONFLICT") }) } };
export const healthEndpoints: EndpointSpec[] = [
  { ...parent, operationId: "getHealthProfile", method: "get", path: profile, summary: "读取健康档案", hint: "直接返回档案；未填写的字段省略。", response: profileSchema },
  { ...parent, operationId: "patchHealthProfile", method: "patch", path: profile, summary: "修改健康档案",
    hint: "省略的字段保持不变；null 清除该字段。", request: profilePatchSchema, response: profileSchema, errorResponses: invalid },
  { ...parent, operationId: "listHealthRecords", method: "get", path: records, summary: "列出健康记录",
    hint: "可按 kind 筛选；from/to 是 UTC 日期，起始含、结束不含；按发生时间从新到旧排序。", query: recordListQuery, response: recordListSchema, errorResponses: invalid },
  { ...parent, operationId: "createHealthRecord", method: "post", path: records, summary: "新建健康记录",
    hint: "occurredAt 必须含时区，返回 UTC。details 字段随记录类型变化；症状可关联已有饮食或运动记录，删除关联目标时清除链接。", request: recordCreateSchema, response: recordSchema, successStatus: 201, errorResponses: invalid },
  { ...parent, operationId: "getHealthRecord", method: "get", path: record, summary: "读取健康记录", hint: "按 ID 返回记录；记录不存在时返回 404。", response: recordSchema, errorResponses: notFound },
  { ...parent, operationId: "patchHealthRecord", method: "patch", path: record, summary: "修改健康记录",
    hint: "expectedVersion 必须等于回读记录的 version，否则返回 409；kind 不可修改；details 若提供则整体替换且必须匹配记录原有类型，传 {} 清空。",
    request: versionedRecordPatchSchema, response: recordSchema, errorResponses: { ...invalid, ...notFound, ...conflict } },
  { ...parent, operationId: "deleteHealthRecord", method: "delete", path: record, summary: "删除健康记录", hint: "永久删除，成功返回 204。饮食或运动记录被删除时，清除指向它的症状关联。",
    response: z.undefined(), successStatus: 204, errorResponses: notFound },
];
