/**
 * GitLab 仓库文件列表（`/-/tree/...`）与文件顶栏，含自建实例。
 *
 * 选择器与站点差异来自 material-icons-browser-extension 的 src/providers/gitlab.ts
 * （MIT）。GitLab 的 SVG 由 Vue 管理，替换节点会重复渲染，所以只清内容、改样式。
 */

import type { FileIconProvider, IconApplication } from '../types';
import { ICON_ATTRIBUTE } from '../types';
import { patchStyles } from './shared';

const ICON_STYLES = {
  'background-position': 'center',
  'background-repeat': 'no-repeat',
  'background-size': 'contain',
  // 图标画成背景图后，svg 自身的内容与描边要彻底隐形，否则会叠一层。
  color: 'transparent',
  fill: 'transparent',
  height: '16px',
  width: '16px',
} as const;

const gitlab: FileIconProvider = {
  id: 'gitlab',
  hostnames: ['gitlab.com'],
  // 自建实例没有固定域名，靠站点在 <head> 里打的标记认出来。
  detect: 'head meta[content="GitLab"]',
  selectors: {
    row: `table[data-testid="file-tree-table"].table.tree-table tr.tree-item,
      table[data-qa-selector="file_tree_table"] tr,
      a[data-testid="file-row"],
      a[data-track-label="file"],
      .file-header-content,
      .gl-card[data-testid="release-block"] .js-assets-list ul li`,
    filename: `.tree-item-file-name .tree-item-link,
      .tree-item-file-name,
      span[data-testid="file-row-name-container"],
      a[data-track-label="file"] span.gl-truncate,
      .file-header-content .file-title-name,
      .file-header-content .gl-link,
      .gl-link`,
    icon: `.tree-item-file-name .tree-item-link svg,
      .tree-item svg, .file-header-content svg:not(.gl-button-icon),
      a[data-testid="file-row"] svg,
      a[data-track-label="file"] svg,
      .gl-link svg.gl-icon[data-testid="doc-code-icon"]`,
  },

  isDirectory: (_row, icon) =>
    ['folder-icon', 'folder-open-icon'].includes(icon.getAttribute('data-testid') ?? ''),
  isSubmodule: (row) => row.querySelector('a')?.classList.contains('is-submodule') ?? false,
  isSymlink: (_row, icon) => icon.getAttribute('data-testid') === 'symlink-icon',
  isExpanded: (row, icon) =>
    icon.getAttribute('data-testid') === 'folder-open-icon' ||
    row.getAttribute('aria-expanded') === 'true' ||
    row.classList.contains('is-open'),

  transformFileName: (row, fileName) => {
    // 文件树把长文件名拆在多个截断 span 里，文本拼接后可能带省略号；
    // 完整的名字在 `data-qa-file-name` 上。
    const fullName = row
      .querySelector('span[data-testid="file-row-name-container"]')
      ?.getAttribute('data-qa-file-name');
    if (fullName) return fullName;

    // Releases 页的 `Source code (zip)` 行。
    if (
      row.parentElement?.parentElement?.classList.contains('js-assets-list') &&
      fileName.includes('Source code')
    ) {
      return fileName.replace(/\s+\((.*?)\)$/, '.$1');
    }

    return fileName;
  },

  applyIcon: (icon, iconUrl): IconApplication => {
    const originalHtml = icon.innerHTML;
    const restoreStyles = patchStyles(icon, { ...ICON_STYLES, 'background-image': `url("${iconUrl}")` });
    icon.replaceChildren();
    icon.setAttribute(ICON_ATTRIBUTE, '');

    return {
      element: icon,
      revert() {
        restoreStyles();
        icon.innerHTML = originalHtml;
        icon.removeAttribute(ICON_ATTRIBUTE);
      },
    };
  },
};

export default gitlab;
