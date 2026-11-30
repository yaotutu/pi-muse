import { z } from "zod";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";
import {
  agendaCreateSchema,
  agendaItemView,
  agendaItemsQuerySchema,
  agendaItemsResponse,
  agendaReminderInputSchema,
  agendaUpdateSchema,
} from "./agenda-contract.js";

export const agendaEndpoints: EndpointSpec[] = [
  // ---- 日程条目 ----
  {
    operationId: "listAgendaItems",
    method: "get",
    path: "/api/agenda/items",
    tag: "日程",
    summary: "查询日程条目",
    hint:
      "查询日程条目。status 默认 open（未完成），可选 completed 或 all；q 对标题与备注做不区分大小写的包含匹配；" +
      "from/to 是自然日范围，from 含、to 不含，按条目覆盖到的自然日过滤——覆盖范围来自安排、截止时间和未取消的提醒，" +
      "因此只看某一天的提醒也能命中条目。排序按安排或截止时间从早到晚，无时间的条目排在最后。",
    auth: true,
    query: agendaItemsQuerySchema,
    response: agendaItemsResponse,
  },
  {
    operationId: "getAgendaItem",
    method: "get",
    path: "/api/agenda/items/:id",
    tag: "日程",
    summary: "读取单条日程条目",
    hint: "按 ID 读取条目及其提醒；条目不存在返回 404。",
    auth: true,
    response: agendaItemView,
  },
  {
    operationId: "createAgendaItem",
    method: "post",
    path: "/api/agenda/items",
    tag: "日程",
    summary: "新建日程条目",
    hint:
      "新建条目并返回 201。title 必填；schedule/due 缺省表示未定时间。reminders 可随条目一起创建：" +
      "绝对提醒给 date（缺省时刻 09:00，按服务端时区解释）或 at，相对提醒给 offsetMinutes 并要求条目有对应锚点" +
      "（before_start 需要 schedule，before_due 需要 due）。绝对提醒自带日期，条目没有安排或截止时也能只挂提醒；" +
      "没有锚点的相对提醒返回 400。服务端不会自动置顶，pinnedAt 恒为 null。",
    auth: true,
    request: agendaCreateSchema,
    response: agendaItemView,
    successStatus: 201,
  },
  {
    operationId: "updateAgendaItem",
    method: "patch",
    path: "/api/agenda/items/:id",
    tag: "日程",
    summary: "修改日程条目",
    hint:
      "按字段修改条目，未出现的字段保持不变，notes/schedule/due 传 null 表示清空。" +
      "completed=true 会记录完成时间并取消该条目尚未触发的提醒，completed=false 只清除完成标记、不复活已取消的提醒。" +
      "pinned=true 记录置顶时间（重复置顶保留原置顶时间），pinned=false 清除置顶。" +
      "schedule/due 变化后，仍在等待的相对提醒按新锚点重算触发时刻；锚点被清空的相对提醒被取消。" +
      "条目不存在返回 404。",
    auth: true,
    request: agendaUpdateSchema,
    response: agendaItemView,
  },
  {
    operationId: "deleteAgendaItem",
    method: "delete",
    path: "/api/agenda/items/:id",
    tag: "日程",
    summary: "删除日程条目",
    hint: "永久删除条目及其提醒。客户端应先确认，条目不存在返回 404。",
    auth: true,
    response: z.object({ ok: z.literal(true) }),
  },
  // ---- 提醒 ----
  {
    operationId: "addAgendaReminder",
    method: "post",
    path: "/api/agenda/items/:id/reminders",
    tag: "日程",
    summary: "新增提醒",
    hint:
      "给条目追加一条提醒并返回整条条目。提醒形态与新建条目时一致：绝对提醒给 date（可带 time，缺省 09:00，"+
      "按服务端时区解释）或 at；before_start / before_due 给 offsetMinutes 并要求条目有对应锚点，" +
      "没有锚点时返回 400。绝对提醒自带日期，条目没有安排或截止时也能只挂提醒。条目不存在返回 404。",
    auth: true,
    request: agendaReminderInputSchema,
    response: agendaItemView,
  },
  {
    operationId: "replaceAgendaReminder",
    method: "patch",
    path: "/api/agenda/items/:id/reminders/:reminderId",
    tag: "日程",
    summary: "替换提醒",
    hint:
      "用新的提醒定义替换指定提醒并返回整条条目。提醒身份（id）保持不变，触发状态回到 pending，" +
      "旧的 at / offsetMinutes 随形态一起替换。条目或提醒不存在返回 404。",
    auth: true,
    request: agendaReminderInputSchema,
    response: agendaItemView,
  },
  {
    operationId: "cancelAgendaReminder",
    method: "delete",
    path: "/api/agenda/items/:id/reminders/:reminderId",
    tag: "日程",
    summary: "取消提醒",
    hint:
      "取消指定提醒并返回整条条目；提醒状态变为 cancelled 并保留在条目里（不物理删除）。" +
      "已触发的提醒保留触发事实，不会被回退。条目或提醒不存在返回 404。",
    auth: true,
    response: agendaItemView,
  },
];
