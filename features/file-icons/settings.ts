/**
 * 运行时读取自己的设置。
 *
 * 宿主只负责「开 / 关」这个功能，文件夹风格是功能自带的选项：它变化时需要
 * 重画已经替换过的图标，所以运行时自己订阅同一份设置项。
 */

import { featureSettings, type FeatureSettings } from '@/utils/feature-settings';
import { FILE_ICONS_ID, FOLDER_STYLE_OPTION } from './definition';
import type { FolderStyle } from './lookup';

/** `featureSettings` 只依赖这三个字段，功能定义本体留在 `index.ts`。 */
const featureLike = {
  id: FILE_ICONS_ID,
  defaultEnabled: false,
  options: [FOLDER_STYLE_OPTION],
} as const;

export function fileIconsSettings() {
  return featureSettings(featureLike);
}

/** 选项归一化：只认 `classic`，其余（含脏数据）一律按默认的按名区分。 */
export function folderStyleFrom(settings: FeatureSettings): FolderStyle {
  return settings.options[FOLDER_STYLE_OPTION.key] === 'classic' ? 'classic' : 'specific';
}
