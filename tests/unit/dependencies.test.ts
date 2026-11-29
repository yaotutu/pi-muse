import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { resolve, relative, dirname, join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { loadPrompt } from "../../src/agent/prompts/loader.js";
import { z } from "zod";
import { collectBusinessReferenceReaders } from "../../src/modules/business-references.js";
import { capabilities } from "../../src/modules/catalog.js";
import type { Capability } from "../../src/modules/contract.js";
import { mainSqliteModules } from "../../src/storage/sqlite-registry.js";

const sourceRoot = resolve(import.meta.dirname, "../../src");
const listSources = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => {
    const file = join(directory, entry.name);
    return entry.isDirectory() ? listSources(file) : Promise.resolve(file.endsWith(".ts") ? [file] : []);
  }))).flat();
};

/** 使用已有 TypeScript parser，不引入 lint/依赖图框架；检查静态、动态和类型 import。 */
const importsOf = (file: string, text: string) => {
  const imports: string[] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier))
      imports.push(node.moduleSpecifier.text);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal))
      imports.push(node.argument.literal.text);
    if (ts.isExternalModuleReference(node) && ts.isStringLiteral(node.expression))
      imports.push(node.expression.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require")) && node.arguments[0] && ts.isStringLiteral(node.arguments[0]))
      imports.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return imports;
};

const isDomain = (path: string) => path.includes("/domain/") ||
  /^conversation\/(?:messages|sessions)\/[^/]+$/.test(path);

test("domain code depends on domain, shared values and native IDs", async () => {
  const files = await listSources(sourceRoot);
  const domains = files.filter((file) => isDomain(relative(sourceRoot, file)));
  assert.ok(domains.some((file) => relative(sourceRoot, file).startsWith("modules/")));
  for (const file of domains) {
    for (const dependency of importsOf(file, await readFile(file, "utf8"))) {
      if (dependency === "node:crypto") continue;
      assert.ok(dependency.startsWith("."), `${relative(sourceRoot, file)} imports external ${dependency}`);
      const target = relative(sourceRoot, resolve(dirname(file), dependency));
      assert.ok(isDomain(target) || target.startsWith("shared/"), `${relative(sourceRoot, file)} imports outer layer ${dependency}`);
    }
  }
});

test("business modules do not read model IDs to select behavior", async () => {
  for (const file of await listSources(join(sourceRoot, "modules"))) {
    const source = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === "modelId") {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        assert.fail(`src/${relative(sourceRoot, file)}:${line + 1}: business modules may not read model IDs; use the same tool and prompt for every model`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
});

test("every capability directory is registered through its public entry", async () => {
  const root = join(sourceRoot, "modules");
  const directories = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const catalog: Readonly<Record<string, Capability>> = capabilities;
  assert.deepEqual(Object.keys(catalog).sort(), directories, "src/modules/catalog.ts must register every src/modules/<id>/ directory");
  for (const id of directories) {
    const directory = join(root, id);
    const entry = `src/modules/${id}/index.ts`;
    const module = await import(pathToFileURL(join(directory, "index.ts")).href);
    const registered = catalog[id];
    assert.match(id, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, `${entry}: invalid capability directory name`);
    assert.equal(registered.id, id, `${entry}: capability id must match its directory`);
    assert.equal(registered, module.capability, `${entry}: catalog must register the exported capability`);
    const children = await readdir(directory);
    if (registered.http || children.includes("http")) {
      assert.ok(registered.http?.endpoints.length, `${entry}: HTTP requires routes and at least one endpoint in capability.http`);
    }
    const files = await listSources(directory);
    if (files.includes(join(directory, "agent/subagent.ts"))) {
      assert.ok(registered.subagent, `${entry}: agent/subagent.ts requires capability.subagent`);
    }
    for (const file of files.filter((file) => relative(directory, file).startsWith("storage/"))) {
      const imports = importsOf(file, await readFile(file, "utf8"));
      if (imports.some((dependency) => resolve(dirname(file), dependency) === join(sourceRoot, "storage/sqlite-modules.js"))) {
        assert.ok(registered.sqlite, `${entry}: ${relative(directory, file)} requires capability.sqlite`);
      }
    }
    if (files.some((file) => /^domain\/(?:[a-z-]+-)?scheduler\.ts$/.test(relative(directory, file)))) {
      assert.ok(registered.background, `${entry}: the scheduler must be declared as capability.background`);
    }
    const skillRoot = join(directory, "agent/skills");
    const skills = await readdir(skillRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const skill = registered.tools?.skill;
    assert.deepEqual(skills.sort(), skill ? [skill.name] : [], `${entry}: agent/skills must match capability.tools.skill`);
    if (skill) {
      assert.equal(skill.directory, `modules/${id}/agent/skills/${skill.name}`, `${entry}: skill must belong to the capability`);
      assert.match(await readFile(join(sourceRoot, skill.directory, "SKILL.md"), "utf8"), /^name:\s*\S+/m, `${entry}: Skill metadata is missing`);
    }
    const promptPath = registered.tools?.promptPath;
    if (promptPath) {
      assert.ok(posix.normalize(promptPath).startsWith(`modules/${id}/agent/prompts/`), `${entry}: ${promptPath} must belong to the capability`);
      assert.doesNotThrow(() => loadPrompt(promptPath), `${entry}: could not load ${promptPath}`);
    }
  }
});

test("business references require a unique detail operation owned by their module", () => {
  const agenda = capabilities.agenda;
  const [reference] = agenda.businessReferences;
  const detail = agenda.http.endpoints.find((endpoint) => endpoint.operationId === reference.readOperationId)!;
  assert.deepEqual(collectBusinessReferenceReaders([agenda]).get(reference.kind), {
    moduleId: "agenda", operationId: "getAgendaItem", path: "/api/agenda/items/:id", idParameter: "id",
  });

  const { http, ...withoutHttp } = agenda;
  // @ts-expect-error 声明聊天引用时，类型要求同一模块提供 HTTP。
  const missingHttp: Capability = withoutHttp;
  const otherModule = { ...agenda, id: "other", http: { ...http, endpoints: [] } };
  for (const invalid of [missingHttp, otherModule]) {
    assert.throws(() => collectBusinessReferenceReaders([invalid]),
      /businessReferences agenda_item: getAgendaItem must name one HTTP operation in the same module/);
  }
  for (const invalid of [
    { ...detail, method: "patch" as const },
    { ...detail, path: "/api/agenda/items" },
    { ...detail, path: "/api/agenda/items/:scope/:id" },
    { ...detail, query: z.object({ scope: z.string() }) },
  ]) {
    const module = { ...agenda, http: { ...http, endpoints: [invalid] } };
    assert.throws(() => collectBusinessReferenceReaders([module]),
      /src\/modules\/agenda\/index\.ts: businessReferences agenda_item: getAgendaItem must be a GET/);
  }
  assert.throws(() => collectBusinessReferenceReaders([agenda, { ...agenda, id: "other" }]),
    /src\/modules\/other\/index\.ts: businessReferences agenda_item: duplicate kind already registered by agenda/);
});

test("production imports use capability public entries and contracts", async () => {
  const modules = /^modules\/([^/]+)\/(.+)$/;
  const httpContract = /^http\/[a-z0-9-]+-contract\.[jt]s$/;
  for (const file of await listSources(sourceRoot)) {
    const from = relative(sourceRoot, file);
    const owner = modules.exec(from);
    const isHttpContract = owner && httpContract.test(owner[2]);
    for (const dependency of importsOf(file, await readFile(file, "utf8"))) {
      if (!dependency.startsWith(".")) continue;
      const target = relative(sourceRoot, resolve(dirname(file), dependency));
      const match = modules.exec(target);
      if (isHttpContract) {
        assert.ok(isDomain(target) || target.startsWith("shared/") || /\/http\/[a-z0-9-]+-contract\.js$/.test(target),
          `${from} imports ${dependency}; public HTTP contracts may use domain, shared, or other HTTP contracts`);
      }
      if (owner) {
        assert.notEqual(target, "modules/catalog.js", `${from} imports the host capability catalog ${dependency}; declare dependencies explicitly`);
        if (/^(http|agent)\//.test(owner[2]) && owner[1] === match?.[1]) {
          assert.ok(!/^(storage\/|index\.js$)/.test(match[2]), `${from} imports ${dependency}; adapt the domain service supplied by the host`);
        }
      }
      if (!match || owner?.[1] === match[1]) continue;
      assert.ok(
        match[2] === "index.js" || match[2].startsWith("domain/") || httpContract.test(match[2]),
        `${from} imports private capability code ${dependency}; use ${match[1]}/index.ts or a public contract`,
      );
    }
  }
});

test("registered SQLite modules have distinct ledger ids and table owners", () => {
  const ledgers = new Set<string>();
  const tables = new Map<string, string>();
  for (const module of mainSqliteModules) {
    assert.ok(!ledgers.has(module.id), `Duplicate SQLite module id: ${module.id}`);
    ledgers.add(module.id);
    assert.ok(module.tables.length && module.ddl.length, `SQLite module ${module.id} must declare its tables and DDL`);
    for (const table of module.tables) {
      assert.ok(!tables.has(table), `SQLite table ${table} is declared by ${tables.get(table)} and ${module.id}`);
      tables.set(table, module.id);
    }
  }
});

test("browser core and protocol adapters stay independently extractable", async () => {
  const owner = "modules/browser";
  const browserCoreFiles = [
    ...(await listSources(join(sourceRoot, owner, "domain"))),
    ...(await listSources(join(sourceRoot, owner, "driver"))),
  ];
  for (const file of browserCoreFiles) {
    for (const dependency of importsOf(file, await readFile(file, "utf8"))) {
      if (["node:crypto", "node:dns/promises", "node:fs/promises", "node:net", "node:path", "playwright-core"].includes(dependency)) continue;
      assert.ok(dependency.startsWith("."), `${relative(sourceRoot, file)} imports external ${dependency}`);
      const target = relative(sourceRoot, resolve(dirname(file), dependency));
      assert.ok(target.startsWith(`${owner}/domain/`) || target.startsWith("shared/"),
        `${relative(sourceRoot, file)} couples to non-browser target ${dependency}`);
    }
  }

  for (const name of ["browser.ts", "browser-websocket.ts"]) {
    const file = join(sourceRoot, owner, "http", name);
    for (const dependency of importsOf(file, await readFile(file, "utf8"))) {
      if (!dependency.startsWith(".")) continue;
      const target = relative(sourceRoot, resolve(dirname(file), dependency));
      assert.ok(target.startsWith(`${owner}/domain/`) || target.startsWith(`${owner}/http/browser-contract`) || target.startsWith(`${owner}/http/browser-viewer-page`),
        `${relative(sourceRoot, file)} couples browser transport to ${dependency}`);
    }
  }
});

test("unit and integration suites are explicitly discovered, bounded, and support files are not tests", async () => {
  const packageFile = JSON.parse(await readFile(resolve(sourceRoot, "../package.json"), "utf8"));
  assert.ok(packageFile.scripts.test.includes("tests/unit/*.test.ts"));
  assert.ok(packageFile.scripts.test.includes("tests/integration/*.test.ts"));
  assert.ok(packageFile.scripts.test.includes("--test-concurrency=1"));
  assert.ok(packageFile.scripts.test.includes("--test-timeout=60000"));
  assert.ok(!packageFile.scripts.test.includes("tests/support/*.test.ts"));
  assert.ok(!packageFile.scripts.test.includes("|| true"));
  for (const directory of ["unit", "integration"])
    assert.ok((await readdir(resolve(sourceRoot, "../tests", directory))).some((name) => name.endsWith(".test.ts")));
});

test("local E2E and live commands stay separate, bounded and excluded from default model-free checks", async () => {
  const packageFile = JSON.parse(await readFile(resolve(sourceRoot, "../package.json"), "utf8"));
  const scripts = packageFile.scripts as Record<string, string>;
  assert.match(scripts["test:e2e"], /pnpm build/);
  assert.match(scripts["test:e2e"], /tests\/e2e\/\*\.test\.ts/);
  assert.match(scripts["test:e2e"], /--test-concurrency=1/);
  assert.match(scripts["test:e2e"], /--test-timeout=90000/);
  assert.match(scripts["test:live"], /tests\/live\/run\.ts/);
  assert.equal(scripts.check, "pnpm typecheck && pnpm test && pnpm test:e2e && pnpm --dir web build && git diff --check");
  for (const name of ["test", "test:e2e", "check"]) assert.ok(!scripts[name].includes("test:live") && !scripts[name].includes("tests/live"));
});
