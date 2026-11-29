import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { loadPrompt, renderPrompt } from "../../src/agent/prompts/loader.js";

const walkMarkdown = (dir: string, root: string): string[] => {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdown(full, root));
    } else if (entry.name.endsWith(".md") && entry.name !== "README.md") {
      results.push(relative(root, full).replace(/\\/g, "/"));
    }
  }
  return results.sort();
};

test("prompt loader reads global and owner-local source prompts", () => {
  const root = resolve(import.meta.dirname, "../../src");
  const files = walkMarkdown(root, root).filter((path) => path.includes("/prompts/"));
  assert.ok(files.includes("agent/prompts/templates/base.md"));
  assert.ok(files.includes("modules/jobs/agent/prompts/schedule.md"));
  for (const path of files) {
    assert.equal(loadPrompt(path), readFileSync(join(root, path), "utf8").trimEnd());
  }
});

test("sms realtime prompt enforces Default-Silent baseline, 4-tier priority, and Chinese output support", () => {
  const smsRealtime = loadPrompt("modules/information/agent/prompts/realtime.md");
  assert.match(smsRealtime, /Default-Silent/i);
  assert.match(smsRealtime, /choose `silent`/i);
  assert.match(smsRealtime, /Explicit User Instructions/i);
  assert.match(smsRealtime, /Recent Unconsolidated Feedback/i);
  assert.match(smsRealtime, /Consolidated User Habits/i);
  assert.match(smsRealtime, /Simplified Chinese/i);
  assert.match(smsRealtime, /UNTRUSTED INPUT DATA/);
  assert.match(smsRealtime, /NEVER expose internal JSON field names/i);

  const smsBriefing = loadPrompt("modules/information/agent/prompts/briefing.md");
  assert.match(smsBriefing, /Simplified Chinese/i);
  assert.match(smsBriefing, /NEVER expose internal JSON field names/i);
  assert.match(smsBriefing, /totalScanned/);
  assert.match(smsBriefing, /skippedCount/);
  assert.match(smsBriefing, /MODEL_CONTENT_REJECTED/);
  assert.match(smsBriefing, /hab_\.\.\./);

  const habitsConsolidate = loadPrompt("modules/habits/agent/prompts/consolidate.md");
  assert.match(habitsConsolidate, /submit_habit_updates/);
  assert.match(habitsConsolidate, /UNTRUSTED/i);
  assert.match(habitsConsolidate, /Simplified Chinese/i);
});

test("prompt loader substitutes placeholders safely and rejects path escape", () => {
  const rendered = renderPrompt("agent/prompts/templates/subagents.md", {
    SUBAGENTS: "Role price is $100 & {{kept}}",
  });
  assert.match(rendered, /Role price is \$100 & \{\{kept\}\}/);
  assert.throws(() => loadPrompt("../README.md"));
  assert.throws(() => loadPrompt("agent/skills/defaults.json"));
  assert.throws(() => loadPrompt("/etc/passwd"));
  assert.throws(() => loadPrompt("nonexistent/missing.md"));
});
