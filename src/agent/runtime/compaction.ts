/** 按模型窗口比例计算压缩参数：约 85% 触发压缩，不再按写代码场景砍半预留。 */
export const buildCompactionSettings = (contextWindow: number, maxTokens: number) => {
  const maxReserve = Math.max(1024, Math.floor(contextWindow * 0.25));
  const reserveTokens = Math.min(
    maxReserve,
    Math.max(Math.min(maxTokens, maxReserve), Math.floor(contextWindow * 0.15)),
    32768,
  );
  const keepRecentTokens = Math.min(
    16384,
    Math.max(2048, Math.floor(contextWindow * 0.12)),
    Math.max(1024, Math.floor((contextWindow - reserveTokens) * 0.5)),
  );
  return {
    enabled: true as const,
    reserveTokens,
    keepRecentTokens,
  };
};
