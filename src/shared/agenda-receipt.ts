// 已保存的事项操作回执。聊天只展示快照，修改时按 itemId 回读业务事实。
export const AGENDA_RECEIPT_KINDS = [
  "item_created", "schedule_created", "reminder_created", "reminder_added", "item_updated", "item_completed",
] as const;

export type AgendaReceipt = {
  id: string;
  itemId: string;
  title: string;
  kind: typeof AGENDA_RECEIPT_KINDS[number];
  when?: string;
  timeZone?: string;
};
