import { cp, lstat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const source = resolve(import.meta.dirname, "../src");
const destination = process.argv[2] ? resolve(process.argv[2]) : resolve(import.meta.dirname, "../dist");
if (source === destination || source.startsWith(destination + sep) || destination.startsWith(source + sep)) {
  throw new Error("Build resources must be copied outside the source tree");
}

// 文本资源与其编译后的模块同层部署。实例数据不在源码目录。
const resourceExtensions = new Set([".md", ".json", ".txt", ".csv", ".yaml", ".yml"]);
await cp(source, destination, {
  recursive: true,
  filter: async (path) => {
    const entry = await lstat(path);
    return entry.isDirectory() || (entry.isFile() && resourceExtensions.has(extname(path)));
  },
});
