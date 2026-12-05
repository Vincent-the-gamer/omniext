/**
 * Gitee 仓库文件列表与文件顶栏。站点没有自建实例，只能按域名命中。
 *
 * 选择器与站点差异来自 material-icons-browser-extension 的 src/providers/gitee.ts
 * （MIT）。Gitee 用的是字体图标 `<i class="iconfont">`，只能换节点。
 */

import type { FileIconProvider } from '../types';
import { replaceWithImage } from './shared';

const gitee: FileIconProvider = {
  id: 'gitee',
  hostnames: ['gitee.com'],
  detect: null,
  selectors: {
    row: `#git-project-content .tree-content .row.tree-item,
      .file_title,
      .blob-description,
      .release-body .releases-download-list .item`,
    filename: `.tree-list-item > a,
      .tree-item-submodule-name a,
      span.file_name,
      a`,
    // 文件顶栏的删除按钮同样是 iconfont，排除掉。
    icon: 'i.iconfont:not(.icon-delete), i.icon',
  },

  isDirectory: (_row, icon) => icon.classList.contains('icon-folders'),
  isSubmodule: (_row, icon) => icon.classList.contains('icon-submodule'),
  isSymlink: (_row, icon) => icon.classList.contains('icon-file-shortcut'),
  isExpanded: () => false,

  transformFileName: (row, fileName) => {
    // Releases 页的 `Source code (zip)` 行。
    if (row.classList.contains('item') && fileName.includes('Source code')) {
      return fileName.replace(/\s+\((.*?)\)$/, '.$1');
    }

    return fileName;
  },

  // Gitee 的图标位是 18×28 的字体图标，换成图片后要补同样的尺寸。
  applyIcon: (icon, iconUrl) => replaceWithImage(icon, iconUrl, { height: '28px', width: '18px' }),
};

export default gitee;
