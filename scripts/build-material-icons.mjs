/**
 * 把 material-icon-theme 的图标资源转换成扩展能直接用的两份产物。
 *
 * 1. `public/material-icons/*.svg`：只拷贝映射里真正引用到的图标，随扩展打包；
 * 2. `features/file-icons/material-icons.generated.ts`：文件/文件夹名 → 图标
 *    文件名 的查找表，gzip + base64 后作为字符串常量内联。
 *
 * 为什么不把 420KB 的 JSON 直接内联：内容脚本注入到每个页面，未命中仓库站点
 * 时不该为这份表付出解析成本；gzip 后只有 ~62KB，而且只有功能真正开启、确认
 * 是仓库站点后才解压。
 *
 * 图标集本身是 MIT，随包再附一份 LICENSE。
 *
 * 用法：`bun run icons`（dev / build / postinstall 都会自动前置执行）。
 */

import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import packageJson from "material-icon-theme/package.json" with { type: "json" };

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const packageDir = path.dirname(
  fileURLToPath(import.meta.resolve("material-icon-theme/package.json")),
);
const manifestPath = path.join(packageDir, "dist", "material-icons.json");
const iconsDir = path.join(packageDir, "icons");
const outputDir = path.join(rootDir, "public", "material-icons");
const generatedModule = path.join(
  rootDir,
  "features",
  "file-icons",
  "material-icons.generated.ts",
);

/** 生成物里写死的自检样本：数据源一升级就能立刻发现映射被改坏。 */
const SAMPLES = [
  ["package.json", "nodejs.svg"],
  ["index.ts", "typescript.svg"],
  ["app.vue", "vue.svg"],
  ["readme.md", "readme.svg"],
  ["dockerfile", "docker.svg"],
  [".gitignore", "git.svg"],
];

function fail(message) {
  console.error(`\n[icons] ${message}`);
  process.exit(1);
}

if (!existsSync(manifestPath)) {
  fail(
    `找不到 ${manifestPath}。\n` +
      "material-icon-theme 的版本可能变了（dist/material-icons.json 是它的预生成清单）。\n" +
      "先跑 bun install；若仍然缺失，检查 package.json 里锁定的版本。",
  );
}

const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const definitions = manifest.iconDefinitions ?? {};
const availableIcons = new Set(
  (await readdir(iconsDir)).filter((file) => file.endsWith(".svg")),
);

/**
 * 图标 id → 图标文件名。
 * manifest 里的值都是 iconDefinitions 的键，真正的文件名藏在 `iconPath` 里。
 */
function iconFile(id) {
  const iconPath = definitions[id]?.iconPath;
  if (typeof iconPath !== "string") return null;

  const file = path.basename(iconPath);
  return availableIcons.has(file) ? file : null;
}

let collisions = 0;
let missingIcons = 0;

/**
 * 把一张「名字 → 图标 id」的表收敛成「小写名字 → 图标文件名」。
 *
 * 页面里拿到的文件名大小写不可控，统一小写查找；真出现只差大小写且图标不同的
 * 条目时保留先出现的一条，并计数提示。
 */
function resolveTable(table) {
  const resolved = {};

  for (const [name, id] of Object.entries(table ?? {})) {
    const key = name.toLowerCase();
    if (key === "") continue;

    const file = iconFile(id);
    if (file === null) {
      missingIcons += 1;
      continue;
    }

    if (key in resolved) {
      if (resolved[key] !== file) collisions += 1;
      continue;
    }

    resolved[key] = file;
  }

  return resolved;
}

const fileNames = resolveTable(manifest.fileNames);
const fileExtensions = resolveTable(manifest.fileExtensions);
const folderNames = resolveTable(manifest.folderNames);
const folderNamesExpanded = resolveTable(manifest.folderNamesExpanded);
const defaults = {
  file: iconFile(manifest.file) ?? "file.svg",
  folder: iconFile(manifest.folder) ?? "folder.svg",
  folderOpen: iconFile(manifest.folderExpanded) ?? "folder-open.svg",
};

const payload = {
  fileNames,
  fileExtensions,
  folderNames,
  folderNamesExpanded,
  defaults,
};
const payloadJson = JSON.stringify(payload);
const payloadGzip = gzipSync(payloadJson, { level: 9 });
const payloadBase64 = payloadGzip.toString("base64");

const version = packageJson.version;

const generatedSource = `/**
 * 由 scripts/build-material-icons.mjs 生成，请勿手动编辑。
 *
 * 数据来自 material-icon-theme@${version}（MIT）。查找表是 gzip + base64 的
 * 字符串，运行时才解压，避免每个页面都解析一份完整的图标清单。
 */
export const ICON_MAP_GZIP_BASE64 =
  '${payloadBase64}';
`;

// ---- 自检：写产物之前先确认映射没被数据源升级改坏 ----
const problems = [];

for (const [name, expected] of SAMPLES) {
  const actual = fileNames[name] ?? fileExtensions[name.split(".").pop()];
  if (actual !== expected)
    problems.push(`${name}: 期望 ${expected}，实际 ${actual ?? "无"}`);
}

if (folderNames.src !== "folder-src.svg") {
  problems.push(`src: 期望 folder-src.svg，实际 ${folderNames.src ?? "无"}`);
}
if (folderNamesExpanded.src !== "folder-src-open.svg") {
  problems.push(
    `src(展开): 期望 folder-src-open.svg，实际 ${folderNamesExpanded.src ?? "无"}`,
  );
}

if (problems.length > 0) fail(`映射自检失败：\n  ${problems.join("\n  ")}`);

// 先清掉上一次的产物再重写：只动这个 gitignored 目录，避免残留旧版本图标。
await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

const referenced = new Set([
  ...Object.values(fileNames),
  ...Object.values(fileExtensions),
  ...Object.values(folderNames),
  ...Object.values(folderNamesExpanded),
  ...Object.values(defaults),
]);

for (const file of referenced) {
  await copyFile(path.join(iconsDir, file), path.join(outputDir, file));
}

await copyFile(
  path.join(packageDir, "LICENSE"),
  path.join(outputDir, "LICENSE"),
);

await mkdir(path.dirname(generatedModule), { recursive: true });
await writeFile(generatedModule, generatedSource, "utf8");

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

let iconsBytes = 0;
for (const file of referenced) {
  iconsBytes += (await stat(path.join(outputDir, file))).size;
}

console.log(
  [
    `[icons] material-icon-theme@${version}`,
    `  文件名单 ${Object.keys(fileNames).length} 条 / 扩展名 ${Object.keys(fileExtensions).length} 条`,
    `  文件夹名 ${Object.keys(folderNames).length} 条（展开 ${Object.keys(folderNamesExpanded).length} 条）`,
    `  图标文件 ${referenced.size} 个 → public/material-icons（${kb(iconsBytes)}）`,
    `  查找表 JSON ${kb(Buffer.byteLength(payloadJson))} → gzip ${kb(payloadGzip.length)} / base64 ${kb(
      payloadBase64.length,
    )}`,
    `  跳过：无图标 ${missingIcons} 条，大小写冲突 ${collisions} 条`,
  ].join("\n"),
);
