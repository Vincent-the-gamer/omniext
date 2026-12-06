/**
 * 图标查找表的结构与匹配规则。
 *
 * 表由 `scripts/build-material-icons.mjs` 从 material-icon-theme 生成：
 * 键统一小写，值是 `public/material-icons/` 下的 SVG 文件名。
 */

/** 文件夹图标风格：按名字区分，还是统一一个。 */
export type FolderStyle = 'specific' | 'classic';

export interface IconMap {
  /** 完整文件名 → 图标文件，例如 `package.json` → `nodejs.svg`。 */
  fileNames: Record<string, string>;
  /** 小写扩展名（含多级后缀）→ 图标文件，例如 `ts` → `typescript.svg`。 */
  fileExtensions: Record<string, string>;
  /** 文件夹名 → 图标文件，例如 `src` → `folder-src.svg`。 */
  folderNames: Record<string, string>;
  /** 展开状态下的文件夹名 → 图标文件，例如 `src` → `folder-src-open.svg`。 */
  folderNamesExpanded: Record<string, string>;
  /** 兜底图标。 */
  defaults: {
    file: string;
    folder: string;
    folderOpen: string;
  };
}

export interface IconLookup {
  /** 文件或文件夹名，取最后一段。 */
  name: string;
  directory: boolean;
  submodule: boolean;
  symlink: boolean;
  expanded: boolean;
  folderStyle: FolderStyle;
}

/** 按文件名、扩展名或文件夹名解析出对应的 SVG 文件名。 */
export function resolveIconFile(map: IconMap, input: IconLookup): string {
  // 子模块和符号链接在三个站点里都有自己的图标，优先于名字匹配。
  if (input.submodule) return 'folder-git.svg';
  if (input.symlink) return 'folder-symlink.svg';

  const name = input.name.toLowerCase();

  if (!input.directory) {
    const byName = map.fileNames[name];
    if (byName !== undefined) return byName;

    // 从最长的后缀开始试：`index.d.ts` 先看 `d.ts`，再看 `ts`。
    for (const extension of dottedSuffixes(name)) {
      const byExtension = map.fileExtensions[extension];
      if (byExtension !== undefined) return byExtension;
    }

    return map.defaults.file;
  }

  if (input.folderStyle === 'classic') {
    return input.expanded ? map.defaults.folderOpen : map.defaults.folder;
  }

  const byFolder = input.expanded
    ? (map.folderNamesExpanded[name] ?? map.folderNames[name])
    : map.folderNames[name];
  if (byFolder !== undefined) return byFolder;

  return input.expanded ? map.defaults.folderOpen : map.defaults.folder;
}

/** 所有点后缀，最长在前；空后缀（`file.`）直接丢掉。 */
function dottedSuffixes(name: string): string[] {
  const suffixes: string[] = [];

  for (let index = name.indexOf('.'); index !== -1; index = name.indexOf('.', index + 1)) {
    const suffix = name.slice(index + 1);
    if (suffix !== '') suffixes.push(suffix);
  }

  return suffixes;
}
