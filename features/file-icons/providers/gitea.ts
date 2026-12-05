/**
 * Gitea 仓库文件列表，含 gitea.com 与自建实例。
 *
 * 选择器与站点差异来自 material-icons-browser-extension 的 src/providers/gitea.ts
 * （MIT）。Gitea 的图标是站点自己的 `<svg>`，换节点最稳。
 */

import type { FileIconProvider } from '../types';
import { replaceWithImage } from './shared';

const gitea: FileIconProvider = {
  id: 'gitea',
  hostnames: ['gitea.com'],
  // 自建 Gitea 的主容器；和 Forgejo 的页面结构接近，所以探测顺序排在 Forgejo 后面。
  detect: 'body > .full.height > .page-content[role=main]',
  selectors: {
    row: '#repo-files-table .repo-file-item',
    filename: '.repo-file-cell.name a',
    icon: '.repo-file-cell.name svg',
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

export default gitea;
