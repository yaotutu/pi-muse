import type { EndpointSpec } from "../../http/contracts/endpoint-spec.js";
import { notificationPage, notificationQuery, notificationRecord } from "../../shared/notification-contract.js";

export const notificationEndpoints: EndpointSpec[] = [
  {
    operationId: "listNotifications", method: "get", path: "/api/notifications", tag: "通知",
    summary: "按游标补读用户通知",
    hint: "after 缺省为 0，从头读取。按记录的最新变更顺序返回，hasMore 为 true 时继续使用 cursor。按通知 id 去重，用更大的 revision 覆盖旧记录。收到 notification_updated 或重新订阅 /api/events 的 ready 后补读。",
    auth: true, query: notificationQuery, response: notificationPage,
  },
  {
    operationId: "getNotification", method: "get", path: "/api/notifications/:id", tag: "通知",
    summary: "读取单条用户通知及跳转目标",
    hint: "接入端使用通知 ID 读取当前记录。按 target 的类型打开会话运行或日程事项，并回读对应业务状态。通知不存在时返回 404。",
    auth: true, response: notificationRecord,
  },
  {
    operationId: "markNotificationRead", method: "post", path: "/api/notifications/:id/read", tag: "通知",
    summary: "标记用户通知为已读",
    hint: "幂等操作。重复请求返回第一次写入的 readAt，投递状态独立维护。",
    auth: true, response: notificationRecord,
  },
];
