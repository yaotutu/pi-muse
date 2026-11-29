export const BUSINESS_REFERENCE_KINDS = ["agenda_item", "goal"] as const;
export type BusinessReferenceKind = typeof BUSINESS_REFERENCE_KINDS[number];

/** 业务服务读取到的记录，作用域限于当前聊天运行。 */
export type BusinessReferenceCandidate = {
  kind: BusinessReferenceKind;
  id: string;
  title: string;
  /** 同名记录的区分用语，随工具结果提供给助手。 */
  label?: string;
};

/** 绑定到权威助手正文的 UTF-16 半开区间。 */
export type BusinessReference = {
  kind: BusinessReferenceKind;
  id: string;
  text: string;
  start: number;
  end: number;
};

export type RecordBusinessReferences = (candidates: readonly BusinessReferenceCandidate[]) => void;

export type BusinessReferenceUpdate = {
  messageId: string;
  content: string;
  references: BusinessReference[];
};

export const referencesMatchContent = (content: string, references: readonly BusinessReference[]) => {
  let end = 0;
  for (const reference of references) {
    if (!Number.isInteger(reference.start) || !Number.isInteger(reference.end) ||
      reference.start < end || reference.end <= reference.start || reference.end > content.length ||
      content.slice(reference.start, reference.end) !== reference.text) return false;
    end = reference.end;
  }
  return true;
};
