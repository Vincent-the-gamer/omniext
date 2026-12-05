/**
 * GitHub 仓库文件列表（React 文件列表 + 侧边树视图 + 文件顶栏）。
 *
 * 选择器与站点差异来自 material-icons-browser-extension 的 src/providers/github.ts
 * （MIT），按本扩展的接口裁剪；GitHub 的类名随 UI 改版变化，升级时优先对照上游。
 */

import type { FileIconProvider, IconApplication } from '../types';
import { ICON_ATTRIBUTE } from '../types';
import { patchStyles } from './shared';

const ICON_STYLES = {
  'background-position': 'center',
  'background-repeat': 'no-repeat',
  'background-size': 'contain',
} as const;

const github: FileIconProvider = {
  id: 'github',
  hostnames: ['github.com'],
  detect: 'body > div[data-turbo-body]',
  selectors: {
    row: `.js-navigation-container[role=grid] > .js-navigation-item,
      file-tree .ActionList-content,
      a.tree-browser-result,
      .PRIVATE_TreeView-item-content,
      .react-directory-filename-column,
      a[data-testid="up-tree"],
      .Box details .Box-row`,
    filename: `div[role="rowheader"] > span,
      .ActionList-item-label,
      a.tree-browser-result > marked-text,
      .PRIVATE_TreeView-item-content > .PRIVATE_TreeView-item-content-text,
      .react-directory-filename-column a,
      a[data-testid="up-tree"] > div,
      a.Truncate`,
    icon: `.octicon-file,
      .octicon-file-directory-fill,
      .octicon-file-directory-open-fill,
      .octicon-file-submodule,
      .react-directory-filename-column > svg,
      .octicon-package,
      .octicon-file-zip,
      .octicon-file-diff,
      .octicon-file-added,
      .octicon-file-moved,
      .octicon-file-removed`,
  },

  isDirectory: (_row, icon) =>
    icon.getAttribute('aria-label') === 'Directory' ||
    icon.classList.contains('octicon-file-directory-fill') ||
    icon.classList.contains('octicon-file-directory-open-fill') ||
    icon.classList.contains('icon-directory'),
  isSubmodule: (_row, icon) => icon.classList.contains('octicon-file-submodule'),
  isSymlink: (_row, icon) => icon.classList.contains('octicon-file-symlink-file'),
  isExpanded: (_row, icon) => icon.classList.contains('octicon-file-directory-open-fill'),

  transformFileName: (row, fileName) => {
    // 子模块的名字后面跟着一段 commit sha（`libs/core @ 1a2b3c4`），先去掉再匹配。
    if (fileName.includes('@')) {
      return fileName.replace(/\s+@\s+[a-fA-F0-9]{4,}$/, '');
    }

    // Releases 页的 `Source code (zip)` 行：把括号里的后缀变成真正的扩展名。
    if (row.classList.contains('Box-row') && fileName.includes('Source code')) {
      return fileName.replace(/\s+\((.*?)\)$/, '.$1');
    }

    return fileName;
  },

  /**
   * 保留原 `<svg>` 节点、只换掉它画的内容。
   *
   * GitHub 的文件列表是 React 管理的，直接替换节点（或更早的克隆节点方案）会让
   * 它的 SPA 在下一次渲染时崩掉；把图标画成背景图则不动 DOM 结构。
   */
  applyIcon: (icon, iconUrl): IconApplication => {
    const originalHtml = icon.innerHTML;
    const restoreStyles = patchStyles(icon, { ...ICON_STYLES, 'background-image': `url("${iconUrl}")` });
    icon.innerHTML = '';

    // 原 svg 带 fgColor-* 类（当前主题的前景色），图标自己有颜色，但旁边的文件名
    // 链接是继承这个类的，换掉图标后要把它补到链接上，避免文字颜色变化。
    const fgColorClass = Array.from(icon.classList).find((name) => name.startsWith('fgColor-'));
    const link = icon.parentElement?.nextElementSibling?.querySelector('a');
    if (fgColorClass !== undefined && fgColorClass !== 'fgColor-muted') {
      link?.classList.add(fgColorClass);
    }

    icon.setAttribute(ICON_ATTRIBUTE, '');

    return {
      element: icon,
      revert() {
        restoreStyles();
        icon.innerHTML = originalHtml;
        if (fgColorClass !== undefined) link?.classList.remove(fgColorClass);
        icon.removeAttribute(ICON_ATTRIBUTE);
      },
    };
  },
};

export default github;
