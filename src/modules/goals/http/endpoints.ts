import { goalsQuerySchema, createGoalSchema, updateGoalSchema, goalsResponse, goalView, deleteGoalResponse } from "./schemas.js";
import type { EndpointSpec } from "../../../http/contracts/endpoint-spec.js";

export const goalsEndpoints: EndpointSpec[] = [
  // ---- 目标 ----
  {
    operationId: "listGoals",
    method: "get", path: "/api/goals", tag: "目标", summary: "查询目标列表",
    hint: "查询全部长期目标，支持 status、category 过滤以及 sort/order 排序（默认按 updatedAt 倒序）。全量返回目标列表，不分页。未声明或重复查询参数返回 400。",
    auth: true, query: goalsQuerySchema, response: goalsResponse,
  },
  {
    operationId: "getGoal",
    method: "get", path: "/api/goals/:id", tag: "目标", summary: "读取单项目标详情",
    hint: "按 ID 查询目标详情及里程碑列表；目标不存在返回 404。",
    auth: true, response: goalView,
  },
  {
    operationId: "createGoal",
    method: "post", path: "/api/goals", tag: "目标", summary: "创建目标（可含里程碑）",
    hint: "新建目标，初始状态为 active。标题及里程碑标题去除首尾空白后须非空。无效输入返回 400。目标为全局记录，助手按需通过 goal 工具读取。",
    auth: true, request: createGoalSchema, response: goalView,
  },
  {
    operationId: "updateGoal",
    method: "patch", path: "/api/goals/:id", tag: "目标", summary: "修改目标属性或状态",
    hint: "修改目标标题、描述、分类或状态；若更新为 completed，自动勾掉名下全部未完成里程碑；目标不存在返回 404。",
    auth: true, request: updateGoalSchema, response: goalView,
  },
  {
    operationId: "toggleGoalMilestone",
    method: "post", path: "/api/goals/:id/milestones/:mid/toggle", tag: "目标", summary: "勾选/取消里程碑",
    hint: "切换指定里程碑的完成状态（done/doneAt）；全部勾完不自动完成目标（完成是用户的显式决定）；目标或里程碑不存在返回 404。",
    auth: true, response: goalView,
  },
  {
    operationId: "deleteGoal",
    method: "delete", path: "/api/goals/:id", tag: "目标", summary: "删除目标",
    hint: "按目标 ID 彻底删除；目标不存在返回 404。",
    auth: true, response: deleteGoalResponse,
  },
];
