import { randomUUID } from "node:crypto";
import { goalLimits, type Goal, type GoalRepository, type GoalStatus } from "./types.js";

export class GoalInputError extends Error {}

const goalTitle = (value: string, field: string) => {
  const title = value.trim();
  if (!title || title.length > goalLimits.title) {
    throw new GoalInputError(`${field} must contain 1 to ${goalLimits.title} characters after trimming.`);
  }
  return title;
};

const optionalText = (value: string, field: "category" | "description") => {
  if (value.length > goalLimits[field]) {
    throw new GoalInputError(`${field} must contain at most ${goalLimits[field]} characters.`);
  }
  return value.trim();
};

/** 目标业务入口：CRUD、里程碑勾选与状态迁移；不调度、不执行。 */
export const createGoalService = (repository: GoalRepository) => {
  const now = () => new Date().toISOString();
  const updateGoal = (
    id: string,
    patch: { title?: string; description?: string; category?: string; status?: GoalStatus },
  ) => repository.update((items) => {
    const goal = items.find((entry) => entry.id === id);
    if (!goal) return { result: undefined };
    if (patch.title !== undefined) goal.title = goalTitle(patch.title, "Title");
    if (patch.description !== undefined) goal.description = optionalText(patch.description, "description");
    if (patch.category !== undefined) goal.category = optionalText(patch.category, "category") || "general";
    if (patch.status !== undefined) {
      goal.status = patch.status;
      // 完成会勾选尚未完成的里程碑，重新激活保留原有记录。
      if (patch.status === "completed") {
        for (const milestone of goal.milestones) {
          if (milestone.done) continue;
          milestone.done = true;
          milestone.doneAt = now();
        }
      }
    }
    goal.updatedAt = now();
    return { items, result: goal };
  });
  return {
    list: (): Promise<Goal[]> => repository.read(),
    get: async (id: string): Promise<Goal | undefined> =>
      (await repository.read()).find((goal) => goal.id === id),
    create: (
      input: { title: string; description?: string; category?: string; milestones?: string[] },
    ): Promise<Goal> =>
      repository.update((items) => {
        const milestones = input.milestones ?? [];
        if (milestones.length > goalLimits.milestones) {
          throw new GoalInputError(`A goal can have at most ${goalLimits.milestones} milestones.`);
        }
        const goal: Goal = {
          id: randomUUID(),
          title: goalTitle(input.title, "Title"),
          description: optionalText(input.description ?? "", "description"),
          category: optionalText(input.category ?? "", "category") || "general",
          status: "active",
          milestones: milestones.map((title) => ({
            id: randomUUID(),
            title: goalTitle(title, "Milestone title"),
            done: false,
          })),
          createdAt: now(),
          updatedAt: now(),
        };
        items.push(goal);
        return { items, result: goal };
      }),
    edit: updateGoal,
    /** 勾选/取消里程碑；全部勾选不自动完成目标（完成是用户的显式决定）。 */
    toggleMilestone: async (
      goalId: string,
      milestoneId: string,
    ): Promise<{ goal?: Goal; milestone?: { done: boolean } }> =>
      repository.update(
        (items): { items?: Goal[]; result: { goal?: Goal; milestone?: { done: boolean } } } => {
        const goal = items.find((x) => x.id === goalId);
        const milestone = goal?.milestones.find((x) => x.id === milestoneId);
        if (!goal || !milestone) return { result: {} };
        milestone.done = !milestone.done;
        milestone.doneAt = milestone.done ? now() : undefined;
        goal.updatedAt = now();
        return { items, result: { goal, milestone: { done: milestone.done } } };
        },
      ),
    remove: (id: string): Promise<boolean> =>
      repository.update((items) => {
        const before = items.length;
        const next = items.filter((x) => x.id !== id);
        if (next.length === before) return { result: false };
        return { items: next, result: true };
      }),
  };
};

export type GoalService = ReturnType<typeof createGoalService>;
