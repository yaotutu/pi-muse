import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { builtinSkillDirectories, builtinSkillsDefaultsFile } from "../../src/agent/skills/builtin-skills.js";

const projectRoot = resolve(import.meta.dirname, "../..");
const sourceRoot = resolve(projectRoot, "src");
const resourceScript = resolve(projectRoot, "scripts/copy-assets.mjs");
const skillModule = "agent/skills/builtin-skills";

const runNode = (args: string[], cwd: string): string => {
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout;
};

const readResourceLocations = (modulePath: string, cwd: string, source = false) => {
  const code = `
    import { builtinSkillDirectories, builtinSkillsDefaultsFile } from ${JSON.stringify(pathToFileURL(modulePath).href)};
    process.stdout.write(JSON.stringify({ builtinSkillDirectories, builtinSkillsDefaultsFile }));
  `;
  const loader = source ? ["--import", import.meta.resolve("tsx")] : [];
  return JSON.parse(runNode([...loader, "--input-type=module", "-e", code], cwd)) as {
    builtinSkillDirectories: string[];
    builtinSkillsDefaultsFile: string;
  };
};

test("source locates all registered skill directories independently of cwd", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "builtin-skills-source-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const locations = readResourceLocations(resolve(sourceRoot, `${skillModule}.ts`), cwd, true);
  assert.deepEqual(locations.builtinSkillDirectories, builtinSkillDirectories);
  assert.equal(locations.builtinSkillsDefaultsFile, builtinSkillsDefaultsFile);
  const names = new Set<string>();
  for (const directory of builtinSkillDirectories) {
    const content = readFileSync(join(directory, "SKILL.md"), "utf8");
    const name = /^name:\s*(\S+)/m.exec(content)?.[1];
    assert.equal(name, directory.split("/").at(-1), `${directory}: Skill name must match its directory`);
    assert.ok(!names.has(name!), `Duplicate built-in Skill: ${name}`);
    names.add(name!);
    assert.match(content, /description:/);
  }
  const defaults = JSON.parse(readFileSync(builtinSkillsDefaultsFile, "utf8")) as { defaultEnabled: string[] };
  for (const name of defaults.defaultEnabled) assert.ok(names.has(name), `Unknown default built-in Skill: ${name}`);
});

test("copying resources twice preserves owner-relative paths without copying TypeScript", (t) => {
  const output = mkdtempSync(join(tmpdir(), "builtin-skills-copy-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  runNode([resourceScript, output], projectRoot);
  const initial = readdirSync(output, { recursive: true }).sort();
  runNode([resourceScript, output], projectRoot);
  assert.deepEqual(readdirSync(output, { recursive: true }).sort(), initial);
  assert.ok(existsSync(join(output, "modules/jobs/agent/skills/cron/SKILL.md")));
  assert.ok(existsSync(join(output, "modules/jobs/agent/prompts/schedule.md")));
  assert.ok(!existsSync(join(output, `${skillModule}.ts`)));
  assert.ok(!existsSync(join(output, "assets/skills")));
});

test("compiled runtime loads the same skills and prompt from an isolated output directory", (t) => {
  const output = mkdtempSync(join(tmpdir(), "builtin-skills-build-"));
  const cwd = mkdtempSync(join(tmpdir(), "builtin-skills-runtime-"));
  t.after(() => {
    rmSync(output, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  });
  runNode([
    resolve(projectRoot, "node_modules/typescript/bin/tsc"),
    "--ignoreConfig",
    resolve(sourceRoot, `${skillModule}.ts`),
    resolve(sourceRoot, "agent/prompts/loader.ts"),
    "--outDir", output,
    "--rootDir", sourceRoot,
    "--module", "nodenext",
    "--target", "es2023",
    "--strict",
    "--skipLibCheck",
    "--types", "node",
  ], projectRoot);
  runNode([resourceScript, output], projectRoot);

  // 隔离源码和工作目录，运行时仍使用与正常构建相同的已安装依赖。
  symlinkSync(join(projectRoot, "node_modules"), join(output, "node_modules"), "junction");
  const compiled = readResourceLocations(resolve(output, `${skillModule}.js`), cwd);
  const outputPath = (path: string) => resolve(realpathSync(output), relative(sourceRoot, path));
  assert.deepEqual(compiled.builtinSkillDirectories, builtinSkillDirectories.map(outputPath));
  assert.equal(compiled.builtinSkillsDefaultsFile, outputPath(builtinSkillsDefaultsFile));
  for (const directory of builtinSkillDirectories) {
    assert.deepEqual(readFileSync(join(outputPath(directory), "SKILL.md")), readFileSync(join(directory, "SKILL.md")));
  }
  assert.deepEqual(readFileSync(compiled.builtinSkillsDefaultsFile), readFileSync(builtinSkillsDefaultsFile));

  const loader = pathToFileURL(resolve(output, "agent/prompts/loader.js")).href;
  const prompt = "modules/jobs/agent/prompts/schedule.md";
  const result = runNode([
    "--input-type=module", "-e",
    `import { loadPrompt } from ${JSON.stringify(loader)}; process.stdout.write(loadPrompt(${JSON.stringify(prompt)}));`,
  ], cwd);
  assert.equal(result, readFileSync(resolve(sourceRoot, prompt), "utf8").trimEnd());
});
