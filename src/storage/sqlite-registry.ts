import { capabilityList } from "../modules/catalog.js";
import type { SqliteModule } from "./sqlite-modules.js";
import { actionsModule } from "../approvals/storage/actions-schema.js";
import { notificationsModule } from "../notifications/storage/notification-schema.js";
import { messageFeedbackModule } from "../conversation/messages/storage/message-feedback-schema.js";
import { scheduledRunsModule } from "../executions/storage/scheduled-run-repository.js";

/**
 * main.sqlite 的模块注册表。
 *
 * 顺序即建库顺序；账本按模块登记版本，因此新增模块不会影响已有模块的版本。
 */
export const mainSqliteModules: readonly SqliteModule[] = [
  actionsModule,
  messageFeedbackModule,
  notificationsModule,
  scheduledRunsModule,
  ...capabilityList.flatMap(({ sqlite }) => sqlite && sqlite.database !== "private" ? [sqlite.schema] : []),
];
