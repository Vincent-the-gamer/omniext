/**
 * 功能身份与自带选项。
 *
 * 单独放一份，是为了让 `runtime.ts` 能读到同一个设置项，又不用反向依赖
 * `index.ts`（那会形成循环引用）。
 */

import type { FeatureOption } from '@/features/types';

/** 功能 ID，同时是设置存储的键后缀，改动会让已保存的设置失效。 */
export const FILE_ICONS_ID = 'file-icons';

/** 文件夹图标风格，运行时跟着这个选项实时重画。 */
export const FOLDER_STYLE_OPTION: FeatureOption = {
  key: 'folders',
  label: {
    en: 'Folder icons',
    zh: '文件夹图标',
  },
  default: 'specific',
  values: [
    {
      value: 'specific',
      label: {
        en: 'Per-folder icons',
        zh: '按文件夹名区分',
      },
      description: {
        en: 'Known folder names get their own icon (src, node_modules, .github, …); anything else falls back to the generic folder icon.',
        zh: '认识的文件夹按名字用专属图标（src、node_modules、.github 等），其余的用通用文件夹图标。',
      },
    },
    {
      value: 'classic',
      label: {
        en: 'One folder icon',
        zh: '统一文件夹图标',
      },
      description: {
        en: 'Every folder uses the same icon; only the open/closed state changes it.',
        zh: '所有文件夹都用同一个图标，只在展开、收起之间切换。',
      },
    },
  ],
  note: {
    en: 'File icons always follow the file name or extension.',
    zh: '文件图标始终按文件名或扩展名匹配。',
  },
};
