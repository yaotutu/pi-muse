import { monitorsQuerySchema, createMonitorSchema, monitorControlSchema, updateMonitorSchema, monitorsResponse, monitorItem, deleteMonitorResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const monitorsEndpoints: EndpointSpec[] = [
  // ---- 网页监控（Monitors）----
  {
    operationId: "listMonitors",
    method: "get", path: "/api/monitors", tag: "监控", summary: "查询网页监控列表",
    hint: "按条件查询网页监控列表。支持按 sessionId 过滤，支持按 createdAt、lastCheckedAt、status 排序（默认按 createdAt 降序），全量返回，不分页。",
    auth: true, query: monitorsQuerySchema, response: monitorsResponse,
  },
  {
    operationId: "getMonitor",
    method: "get", path: "/api/monitors/:id", tag: "监控", summary: "网页监控详情",
    hint: "读取指定网页监控的配置与检查状态；监控项不存在返回 404。修改监控不改变归属。",
    auth: true, response: monitorItem,
  },
  {
    operationId: "createMonitor",
    method: "post", path: "/api/monitors", tag: "监控", summary: "创建网页监控",
    hint: "创建网页周期监控。change=页面变化通知（首检建基线不通知）；contains=关键词命中通知。📡 结果投递 originSessionId 指定来源，仅省略时投递 main。显式 ID 必须指向已有会话；不存在返回404；删除中返回 409 SESSION_DELETING，客户端刷新列表后由用户重新选择，不自动重试。只有用户删除会话并选择保留时才迁移到主会话。旧扫描不重建会话。",
    auth: true, request: createMonitorSchema, response: monitorItem,
  },
  {
    operationId: "controlMonitor",
    method: "post", path: "/api/monitors/:id/control", tag: "监控", summary: "控制监控（pause/resume/stop）",
    hint: "对网页监控执行状态控制：pause=暂停检查，resume=恢复检查，stop=停止监控（终态）。",
    auth: true, request: monitorControlSchema, response: monitorItem,
  },
  {
    operationId: "updateMonitor",
    method: "patch", path: "/api/monitors/:id", tag: "监控", summary: "修改网页监控",
    hint: "修改网页监控的标题（title）、URL、触发条件（condition）、关键词（value）、检查间隔（intervalMinutes）。若修改了 URL、触发条件或关键词，将自动重置内容指纹与命中基线。监控项不存在返回 404。修改监控不改变归属。",
    auth: true, request: updateMonitorSchema, response: monitorItem,
  },
  {
    operationId: "deleteMonitor",
    method: "delete", path: "/api/monitors/:id", tag: "监控", summary: "删除网页监控",
    hint: "彻底删除指定的网页监控项；监控项不存在返回 404。修改监控不改变归属。",
    auth: true, response: deleteMonitorResponse,
  },
];
