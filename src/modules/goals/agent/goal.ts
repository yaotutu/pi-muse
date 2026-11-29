import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { GoalInputError, type GoalService } from "../domain/goal-service.js";
import type { BusinessReferenceCandidate, RecordBusinessReferences } from "../../../shared/business-reference.js";
import { goalStatuses } from "../domain/types.js";

export const goalAgent = {
  skill: "goal",
  tools: ["goal"],
  promptPath: "modules/goals/agent/prompts/goal.md",
} as const;

/**
 * 对话式目标工具：创建/列表/勾选里程碑/改状态。
 * 目标是用户的长期意图记录，不执行任何东西；模型据此回答规划类问题，
 * 执行靠定时/后台任务。里程碑标题由模型按用户意图拟定。
 */
export const goalTool = (
  goals: Pick<GoalService, "create" | "list" | "toggleMilestone" | "edit">,
  recordBusinessReferences?: RecordBusinessReferences,
) =>
  defineTool({
    name: goalAgent.tools[0],
    label: "Goals & milestones",
    description:
      "Manage the user's long-term goals with milestones. " +
      "create: title, optional description/category, milestones as an array of short titles. " +
      "list: return goal records with progress, goalId, and each milestoneId. Copy these ID fields exactly for updates. " +
      "When naming a listed goal in your answer, use its chatLabel if provided, otherwise its exact title. " +
      "check: toggle one milestone by goalId+milestoneId (from list). " +
      "status: set a goal to active/paused/completed/archived. " +
      "Use only on explicit user requests about their goals.",
    parameters: Type.Object(
      {
        action: Type.Union([
          Type.Literal("create"),
          Type.Literal("list"),
          Type.Literal("check"),
          Type.Literal("status"),
        ]),
        title: Type.Optional(Type.String({ description: "Goal title, required for create." })),
        description: Type.Optional(Type.String({ description: "Goal detail (create)." })),
        category: Type.Optional(Type.String({ description: "Short category like fitness/study." })),
        milestones: Type.Optional(
          Type.Array(Type.String(), { description: "Milestone titles (create)." }),
        ),
        goalId: Type.Optional(Type.String({ description: "Full goal ID returned by list, for check/status." })),
        milestoneId: Type.Optional(Type.String({ description: "Full milestone ID returned by list, for check." })),
        status: Type.Optional(Type.Union(goalStatuses.map((status) => Type.Literal(status)))),
      },
      { additionalProperties: false },
    ),
    execute: async (_id, params) => {
      if (params.action === "create") {
        let goal;
        try {
          goal = await goals.create({
            title: params.title ?? "",
            description: params.description,
            category: params.category,
            milestones: params.milestones,
          });
        } catch (error) {
          if (!(error instanceof GoalInputError)) throw error;
          return { content: [{ type: "text", text: error.message }], details: { denied: true }, isError: true };
        }
        return {
          content: [
            {
              type: "text",
              text: `Goal created (id ${goal.id}): "${goal.title}" with ${goal.milestones.length} milestone(s).`,
            },
          ],
          details: undefined,
        };
      }
      if (params.action === "list") {
        const list = await goals.list();
        const occurrences = new Map<string, number>();
        const counts = new Map<string, number>();
        for (const { title } of list) counts.set(title, (counts.get(title) ?? 0) + 1);
        const references: BusinessReferenceCandidate[] = [];
        const records = list.map(({ id, title, status, milestones }) => {
          const occurrence = (occurrences.get(title) ?? 0) + 1;
          occurrences.set(title, occurrence);
          const chatLabel = counts.get(title) === 1 ? undefined : `${title}（目标 ${occurrence}）`;
          references.push({ kind: "goal", id, title, label: chatLabel });
          return {
            goalId: id,
            title,
            chatLabel,
            status,
            completedMilestones: milestones.filter((milestone) => milestone.done).length,
            milestones: milestones.map(({ id, title, done }) => ({ milestoneId: id, title, done })),
          };
        });
        recordBusinessReferences?.(references);
        return {
          content: [{ type: "text", text: JSON.stringify({ goals: records }) }],
          details: undefined,
        };
      }
      if (params.action === "check") {
        if (!params.goalId || !params.milestoneId)
          return {
            content: [{ type: "text", text: "check needs goalId and milestoneId (see list)." }],
            details: undefined,
            isError: true,
          };
        const result = await goals.toggleMilestone(params.goalId, params.milestoneId);
        if (!result.goal)
          return {
            content: [{ type: "text", text: "Goal or milestone not found." }],
            details: undefined,
            isError: true,
          };
        return {
          content: [
            {
              type: "text",
              text: `Milestone ${result.milestone?.done ? "done" : "reopened"} in "${result.goal.title}".`,
            },
          ],
          details: undefined,
        };
      }
      if (!params.goalId || !params.status)
        return {
          content: [{ type: "text", text: "status needs goalId and status." }],
          details: undefined,
          isError: true,
        };
      const goal = await goals.edit(params.goalId, { status: params.status });
      return {
        content: [
          { type: "text", text: goal ? `Goal "${goal.title}" is now ${goal.status}.` : "Goal not found." },
        ],
        details: undefined,
        isError: !goal,
      };
    },
  });
