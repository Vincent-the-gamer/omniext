import type { FeatureDefinition } from '@/features/types';
import { createPanlinkRuntime } from './runtime';

/**
 * 网盘直链解析：在支持的网盘页面右下角加一个浮动入口，解析当前勾选文件的
 * 下载直链，只列出并支持复制，不调用外部下载工具。
 *
 * 选中的文件、登录令牌与 Cookie 都在页面自己的环境里读取，接口请求也由页面
 * 身份发起，因此沿用当前账号的登录状态与权限，不依赖第三方解析服务。
 */
const panlink: FeatureDefinition = {
  id: 'panlink',
  name: {
    en: 'Cloud drive direct links',
    zh: '网盘直链解析',
  },
  icon: '🔗',
  description: {
    en: 'Adds a floating button on supported cloud drive pages that resolves direct download links for the files you selected, ready to copy.',
    zh: '在支持的网盘页面加一个浮动按钮，解析当前勾选文件的下载直链，可直接复制。',
  },
  details: [
    {
      en: 'Supports Baidu Netdisk, Aliyun Drive / Alipan, Tianyi Cloud, Xunlei Cloud, Quark Cloud Drive and China Mobile Cloud (139). What can be resolved depends on your current login.',
      zh: '支持百度网盘、阿里云盘、天翼云盘、迅雷云盘、夸克网盘、移动云盘（139）；可解析的内容取决于当前账号的登录状态。',
    },
    {
      en: 'Only lists the direct links and lets you copy them — it never opens a download tool or starts a download.',
      zh: '只列出直链并支持复制，不会自动打开下载工具，也不会发起下载。',
    },
    {
      en: 'Selected files are read from the page itself and the drive’s own endpoints are called with your existing session; no third-party parsing service is involved.',
      zh: '选中文件从页面自身读取，接口沿用当前登录状态请求网盘自己的端点，不经过第三方解析服务。',
    },
    {
      en: 'On Baidu Netdisk, Xunlei Cloud and Quark share pages, save the files to your drive first. Aliyun Drive needs the list view to read the selection.',
      zh: '百度网盘、迅雷云盘、夸克网盘的分享页需要先把文件保存到我的网盘；阿里云盘需要在列表视图下勾选文件。',
    },
    {
      en: 'Direct links usually expire after a while and only work while you stay signed in, so use or copy them promptly.',
      zh: '直链通常有时效，并且只在登录状态下可用，请及时使用或复制。',
    },
  ],
  // 首次安装时所有开关都是关闭的，由用户主动开启。
  defaultEnabled: false,
  createRuntime: createPanlinkRuntime,
};

export default panlink;
