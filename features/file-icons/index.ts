import type { FeatureDefinition } from '@/features/types';
import { FILE_ICONS_ID, FOLDER_STYLE_OPTION } from './definition';
import { createFileIconsRuntime } from './runtime';

/**
 * 仓库文件图标：把代码托管站文件列表里的通用图标换成 Material 图标。
 *
 * 图标集来自 material-icon-theme，站点适配参考 material-icons-browser-extension
 * （两者都是 MIT）；图标随扩展打包，浏览仓库时不会发出第三方请求。
 */
const fileIcons: FeatureDefinition = {
  id: FILE_ICONS_ID,
  name: {
    en: 'Repository file icons',
    zh: '仓库文件图标',
  },
  icon: '🗂️',
  description: {
    en: 'Replaces the generic file and folder glyphs in repository file lists with Material icons on GitHub, GitLab, Gitee, Gitea and Forgejo.',
    zh: '在 GitHub、GitLab、Gitee、Gitea、Forgejo 的仓库文件列表里，把通用文件图标换成 Material 图标。',
  },
  details: [
    {
      en: 'Icons match by file name, file extension and folder name, so package.json, *.ts, src/ and .github/workflows/ each look different.',
      zh: '图标按文件名、扩展名和文件夹名匹配：package.json、*.ts、src/、.github/workflows/ 各有各的样式。',
    },
    {
      en: 'Self-hosted GitLab, Gitea and Forgejo instances are recognised by their page markup, so no domain needs to be configured.',
      zh: '自建的 GitLab、Gitea、Forgejo 实例靠页面结构识别，不需要另外配置域名。',
    },
    {
      en: 'Icons are packaged inside the extension (material-icon-theme, MIT); browsing repositories sends nothing to third parties.',
      zh: '图标随扩展一起打包（material-icon-theme，MIT），浏览仓库时不会向第三方发出任何请求。',
    },
    {
      en: 'Switching branches, paging or expanding a folder re-applies icons automatically; turning the switch off restores the original icons without a reload.',
      zh: '切换分支、翻页、展开文件夹后图标会自动补上；关掉开关立即恢复原图标，无需刷新页面。',
    },
  ],
  defaultEnabled: false,
  options: [FOLDER_STYLE_OPTION],
  createRuntime: createFileIconsRuntime,
};

export default fileIcons;
