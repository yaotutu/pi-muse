import type { Monitor } from "../domain/types.js";
import type { MonitorItemDto } from "./schemas.js";

/** 外部投影：脱敏调度器内部补通知状态 pendingNotification，规范化会话字段。 */
export const presentMonitor = (monitor: Monitor): MonitorItemDto => {
  const { pendingNotification: _pending, ...rest } = monitor;
  const originSessionId = rest.originSessionId ?? "main";
  return {
    ...rest,
    originSessionId,
  };
};
