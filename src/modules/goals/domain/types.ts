/**
 * 目标域：用户的长期目标、分类、状态与里程碑。
 * 目标本身不执行任何东西；执行交给定时/后台任务（后续可关联），
 * 这里只维护诚实的状态与进度。
 */
export const goalStatuses = ["active", "paused", "completed", "archived"] as const;
export type GoalStatus = typeof goalStatuses[number];

export const goalLimits = {
  title: 160,
  description: 2000,
  category: 40,
  milestones: 30,
} as const;

export type Milestone = {
  id: string;
  title: string;
  done: boolean;
  doneAt?: string;
};

export type Goal = {
  id: string;
  title: string;
  description: string;
  category: string;
  status: GoalStatus;
  milestones: Milestone[];
  createdAt: string;
  updatedAt: string;
};

/** 目标存储 port；实现由 storage adapter 注入。 */
export type GoalRepository = {
  read: () => Promise<Goal[]>;
  update: <T>(change: (items: Goal[]) => { items?: Goal[]; result: T }) => Promise<T>;
};
