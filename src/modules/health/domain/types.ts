export type Profile = { birthDate?: string; heightCm?: number; notes?: string };
export type ProfilePatch = { [K in keyof Profile]?: Profile[K] | null };
export type RecordDetails = {
  body: { weightKg?: number; bodyFatPercent?: number; systolicMmHg?: number; diastolicMmHg?: number; heartRateBpm?: number };
  diet: { caloriesKcal?: number; notes?: string };
  exercise: { durationMinutes?: number; distanceKm?: number; notes?: string };
  sleep: { durationMinutes?: number; notes?: string };
  water: { volumeMl?: number };
  medication: { dose?: string; notes?: string };
  symptom: { severity?: number; resolved?: boolean; relatedRecordId?: string; notes?: string };
  chronic: { status?: "active" | "resolved"; notes?: string };
};
export type RecordKind = keyof RecordDetails;
export type RecordCreate = { [K in RecordKind]: { kind: K; title: string; occurredAt: string; details: RecordDetails[K] } }[RecordKind];
export type HealthRecord = RecordCreate & { id: string; version: number };
export type RecordPatch = Partial<Pick<RecordCreate, "title" | "occurredAt" | "details">>;
export type RecordListQuery = { kind?: RecordKind; from?: string; to?: string };
