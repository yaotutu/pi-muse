import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { createJobRepository } from "../../src/modules/jobs/storage/job-repository.js";
import { createMemoryRepository } from "../../src/modules/memory/storage/memory-repository.js";
import { defaultIdentity } from "../../src/modules/identity/domain/types.js";
import { createMemoryService } from "../../src/modules/memory/domain/memory-service.js";
import { createJobService } from "../../src/modules/jobs/domain/job-service.js";
import { createActionService } from "../../src/approvals/domain/action-service.js";
import { createTools } from "../../src/agent/tools/index.js";
import { openActionStore, type ActionStore } from "./actions-sqlite-fixture.js";
import { jobsModule } from "../../src/modules/jobs/storage/jobs-schema.js";
import { ensureSqliteModules } from "../../src/storage/sqlite-modules.js";
import type { MonitorService } from "../../src/modules/monitors/domain/monitor-service.js";

/**
 * 子代理（subagent）边界单测：createTools 在 isSubagent=true 下裁剪掉会扩张副作用面、
 * 再起子任务、或读取会话专属指令的能力；写文件审批与读工具保持不变。
 *
 * 工具注册表的合法全集由 src/agent/tools/index.ts 单一权威声明；
 * 本测试只断言裁剪与不可逆集合，不依赖 schedule/monitor 服务的具体行为。
 */

const depsWith = (store: ActionStore, extra: Partial<Parameters<typeof createTools>[0]> = {}) => ({
  root: store.directory,
  memory: createMemoryService(createMemoryRepository(join(store.directory, "memory.md")), { get: async () => ({ ...defaultIdentity }) }),
  jobs: createJobService(createJobRepository(store.managed)),
  actions: createActionService(store.repository),
  // 此处只需进入装配；后续测试只比对工具名称，不调用它们。
  monitors: {} as MonitorService,
  ...extra,
});

test("subagent assembly excludes subagent/schedule/monitor/instructions and exposes no bash", async (t) => {
  const store = await openActionStore("personal-bot-subagent-tools-");
  await store.managed.serialize(() => ensureSqliteModules(store.managed, [jobsModule]));
  t.after(() => store.close());
  // 主代理父线程：拥有全部可裁剪能力，可与子代理注册结果做差集。
  const foreground = createTools(depsWith(store)).map((tool) => tool.name);
  // 子代理装配：isSubagent=true 将 instructions/schedule/monitor 一并裁掉；
  // 写文件仍依赖 actions 形成的人工审批闸门（不能借此推断写路径扩大权限）。
  const subagent = createTools(depsWith(store, { isSubagent: true })).map((tool) => tool.name);
  // 子代理不暴露任何扩张副作用或会话专属能力；bash 从未进入注册表。
  for (const blocked of ["subagent", "schedule", "monitor", "instructions", "bash"]) {
    assert.ok(!subagent.includes(blocked), `subagent must not expose ${blocked}`);
    if (blocked === "bash") {
      assert.ok(!foreground.includes("bash"), "mainline must never expose bash");
    }
  }
  // 子代理可见集合等价于 mainline 减去被裁剪的能力：
  // `subagent` 工具由 session factory 的扩展单独挂载，不进入 createTools。
  assert.deepEqual(
    subagent,
    foreground.filter((name) => !["schedule", "monitor", "instructions"].includes(name)),
  );
  // 写工具与读工具都保留：写仍受 actions 审批控制。
  assert.ok(subagent.includes("write") && subagent.includes("edit"));
  for (const reader of ["read", "grep", "find", "ls", "memory", "currentTime"]) {
    assert.ok(subagent.includes(reader), `subagent must keep ${reader}`);
  }
});
