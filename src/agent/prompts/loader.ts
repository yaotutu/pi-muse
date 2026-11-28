import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

const sourceRoot = resolve(import.meta.dirname, "../..");

const safePromptPath = (relativePath: string): string => {
  if (!relativePath.endsWith(".md") || isAbsolute(relativePath)) {
    throw new Error(`Invalid prompt path: ${relativePath}`);
  }
  const full = resolve(sourceRoot, relativePath);
  const rel = relative(sourceRoot, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Prompt path escapes source directory: ${relativePath}`);
  }
  return full;
};

/** 从资源所属目录读取单份系统提示词模板，拒绝空文件与越界路径。 */
export const loadPrompt = (relativePath: string): string => {
  const text = readFileSync(safePromptPath(relativePath), "utf8").trimEnd();
  if (!text.trim()) {
    throw new Error(`Prompt file is empty: ${relativePath}`);
  }
  return text;
};

/** 加载模板并替换 `{{VAR}}` 占位符，使用函数替换避免 `$` 转义问题。 */
export const renderPrompt = (
  relativePath: string,
  vars: Record<string, string>,
): string => {
  let content = loadPrompt(relativePath);
  for (const [key, value] of Object.entries(vars)) {
    content = content.replaceAll(`{{${key}}}`, () => value);
  }
  return content;
};
