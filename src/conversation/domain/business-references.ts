import type { BusinessReference, BusinessReferenceCandidate } from "../../shared/business-reference.js";

const maxReferences = 100;

/** 只将本轮实际读取的记录绑定到正文。同一显示名称有多个 ID 时保留为纯文本。 */
export const bindBusinessReferences = (content: string, candidates: readonly BusinessReferenceCandidate[]) => {
  const targetsByText = new Map<string, Map<string, BusinessReferenceCandidate>>();
  for (const candidate of candidates) {
    for (const text of [candidate.title, candidate.label]) {
      if (!text || /[\r\n]/.test(text)) continue;
      const targets = targetsByText.get(text) ?? new Map<string, BusinessReferenceCandidate>();
      targets.set(`${candidate.kind}:${candidate.id}`, candidate);
      targetsByText.set(text, targets);
    }
  }
  const found: BusinessReference[] = [];
  const orderedTexts = [...targetsByText.keys()].sort((left, right) => right.length - left.length);
  const occupied: { start: number; end: number }[] = [];
  for (const text of orderedTexts) {
    const targets = targetsByText.get(text)!;
    for (let start = content.indexOf(text); start !== -1; start = content.indexOf(text, start + text.length)) {
      const end = start + text.length;
      if (occupied.some((span) => start < span.end && span.start < end)) continue;
      occupied.push({ start, end });
      // 即使它在标题列表中排在首位，歧义名称也不能退化成某个更短标题的链接。
      if (targets.size === 1) {
        const { kind, id } = targets.values().next().value!;
        found.push({ kind, id, text, start, end });
      }
      if (occupied.length === maxReferences) return found.sort((left, right) => left.start - right.start);
    }
  }
  return found.sort((left, right) => left.start - right.start);
};
