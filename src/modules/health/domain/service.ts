import { randomUUID } from "node:crypto";
import type { HealthRecord, Profile, ProfilePatch, RecordCreate, RecordListQuery, RecordPatch } from "./types.js";

export type HealthRepository = {
  getProfile(): Promise<Profile>;
  updateProfile(change: (current: Profile) => Profile): Promise<Profile>;
  list(query: RecordListQuery, limit?: number): Promise<HealthRecord[]>;
  get(id: string): Promise<HealthRecord | undefined>;
  insert(record: HealthRecord): Promise<HealthRecord>;
  update(id: string, patch: RecordPatch, expectedVersion: number): Promise<HealthRecord | undefined>;
  remove(id: string): Promise<boolean>;
};

export class InvalidRecordDetails extends Error {}
export class HealthRecordConflict extends Error {}
const utc = (value: string) => new Date(value).toISOString();

export const createHealthService = (repository: HealthRepository, onChanged: () => void) => {
  const notify = async <T>(pending: Promise<T>) => {
    const result = await pending;
    if (result !== undefined && result !== false) {
      // 回读信号失败不能把已经提交的结果报告成写入失败。
      try { onChanged(); } catch { /* 订阅恢复时重新读取权威状态。 */ }
    }
    return result;
  };
  return {
    getProfile: () => repository.getProfile(),
    updateProfile: (patch: ProfilePatch) => notify(repository.updateProfile((current) => {
      const next = { ...current };
      for (const key of ["birthDate", "notes"] as const) {
        const value = patch[key];
        if (value === null) delete next[key];
        else if (value !== undefined) next[key] = value;
      }
      if (patch.heightCm === null) delete next.heightCm;
      else if (patch.heightCm !== undefined) next.heightCm = patch.heightCm;
      return next;
    })),
    list: (query: RecordListQuery = {}, limit?: number) => repository.list(query, limit),
    get: (id: string) => repository.get(id),
    create: (input: RecordCreate) => notify(repository.insert({ ...input, id: randomUUID(), version: 1, occurredAt: utc(input.occurredAt) })),
    update: (id: string, patch: RecordPatch, expectedVersion: number) => notify(repository.update(id, {
      ...patch, ...(patch.occurredAt === undefined ? {} : { occurredAt: utc(patch.occurredAt) }),
    }, expectedVersion)),
    remove: (id: string) => notify(repository.remove(id)),
  };
};

export type HealthService = ReturnType<typeof createHealthService>;
