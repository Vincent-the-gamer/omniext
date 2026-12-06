/**
 * Forgejo（Codeberg 等）仓库文件列表，含自建实例。
 *
 * Forgejo 从 Gitea 分支出来，DOM 逐渐分化：新版用 `#repo-files-table .entry`，
 * 老版仍保留 Gitea 的 `.repo-file-item`，所以两个选择器都留。
 *
 * 选择器与站点差异来自 material-icons-browser-extension 的 src/providers/forgejo.ts
 * （MIT）。
 */

import type { FileIconProvider } from '../types';
import { replaceWithImage } from './shared';

const forgejo: FileIconProvider = {
  id: 'forgejo',
  hostnames: ['codeberg.org'],
  // 只有 Forgejo 才有的主题标记；探测顺序要排在 Gitea 之前。
  detect:
    'html[data-theme^="forgejo"], link[href*="theme-forgejo"], meta[name="keywords"][content*="forgejo"]',
  selectors: {
    row: '#repo-files-table .entry, #repo-files-table .repo-file-item',
    filename: '.name a, .repo-file-cell.name a',
    icon: '.name svg, .repo-file-cell.name svg',
  },

  isDirectory: (_row, icon) => icon.classList.contains('octicon-file-directory-fill'),
  isSubmodule: (_row, icon) => icon.classList.contains('octicon-file-submodule'),
  isSymlink: (_row, icon) => icon.classList.contains('octicon-file-symlink-file'),
  isExpanded: (_row, icon) => icon.classList.contains('octicon-file-directory-open-fill'),

  transformFileName: (row, fileName) => {
    // Releases 页的 `Source code (zip)` 行。
    if (row.querySelector('.archive-link') !== null && fileName.includes('Source code')) {
      return fileName.replace(/\s+\((.*?)\)$/, '.$1');
    }

    return fileName;
  },

  applyIcon: (icon, iconUrl) => replaceWithImage(icon, iconUrl),
};

export default forgejo;
