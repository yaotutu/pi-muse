import { z } from "zod";
import type { HealthRecord, RecordCreate, RecordDetails } from "../domain/types.js";

const positive = z.number().positive();
const notes = z.string().trim().min(1).max(4000);
const profileFields = { birthDate: z.iso.date(), heightCm: positive, notes };
export const profileSchema = z.strictObject(profileFields).partial();
export const profilePatchSchema = z.strictObject({
  birthDate: profileFields.birthDate.nullable(), heightCm: positive.nullable(), notes: notes.nullable(),
}).partial();

const details = {
  body: z.strictObject({ weightKg: positive, bodyFatPercent: positive.max(100), systolicMmHg: positive, diastolicMmHg: positive, heartRateBpm: positive }).partial(),
  diet: z.strictObject({ caloriesKcal: positive, notes }).partial(),
  exercise: z.strictObject({ durationMinutes: positive, distanceKm: positive, notes }).partial(),
  sleep: z.strictObject({ durationMinutes: positive, notes }).partial(),
  water: z.strictObject({ volumeMl: positive }).partial(),
  medication: z.strictObject({ dose: z.string().trim().min(1).max(200), notes }).partial(),
  symptom: z.strictObject({ severity: z.number().int().min(1).max(10), resolved: z.boolean(), relatedRecordId: z.uuid(), notes }).partial(),
  chronic: z.strictObject({ status: z.enum(["active", "resolved"]), notes }).partial(),
} satisfies { [K in keyof RecordDetails]: z.ZodType<RecordDetails[K]> };
export const recordKind = z.enum(Object.keys(details) as (keyof RecordDetails)[]);
const occurredAt = z.iso.datetime({ offset: true }).refine((value) => {
  const instant = new Date(value);
  return Number.isFinite(instant.valueOf()) && instant.getUTCFullYear() >= 0 && instant.getUTCFullYear() <= 9999;
}, { message: "UTC year must have four digits" });
const recordFields = { title: z.string().trim().min(1).max(200), occurredAt };
export const recordId = z.uuid();
const recordVersion = z.number().int().positive();
const inputFor = <K extends z.infer<typeof recordKind>>(kind: K) =>
  z.strictObject({ ...recordFields, kind: z.literal(kind), details: details[kind] });
const viewFor = <K extends z.infer<typeof recordKind>>(kind: K) => inputFor(kind).extend({ id: recordId, version: recordVersion });
export const recordCreateSchema = z.discriminatedUnion("kind", [
  inputFor("body"), inputFor("diet"), inputFor("exercise"), inputFor("sleep"),
  inputFor("water"), inputFor("medication"), inputFor("symptom"), inputFor("chronic"),
]) satisfies z.ZodType<RecordCreate>;
export const recordSchema = z.discriminatedUnion("kind", [
  viewFor("body"), viewFor("diet"), viewFor("exercise"), viewFor("sleep"),
  viewFor("water"), viewFor("medication"), viewFor("symptom"), viewFor("chronic"),
]) satisfies z.ZodType<HealthRecord>;
export const recordPatchSchema = z.strictObject({
  ...recordFields,
  details: z.union([details.body, details.diet, details.exercise, details.sleep, details.water, details.medication, details.symptom, details.chronic]),
}).partial();
export const versionedRecordPatchSchema = recordPatchSchema.extend({ expectedVersion: recordVersion });
export const recordListQuery = z.strictObject({ kind: recordKind.optional().describe("仅返回指定类型"),
  from: z.iso.date().optional().describe("起始 UTC 日期，含当天"),
  to: z.iso.date().optional().describe("结束 UTC 日期，不含当天") })
  .refine(({ from, to }) => !from || !to || from < to, { message: "from must precede to" });
export const recordListSchema = z.strictObject({ records: z.array(recordSchema) });
