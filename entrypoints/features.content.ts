import { defineContentScript } from '#imports';
import { startFeatureHost } from '@/features/host';
// 查看器样式随内容脚本一起注入：页面 CSP 不会拦截，普通网页也不会命中这些类名。
import '@/assets/viewer.css';
// B 站直链下载的入口按钮与面板，同样只命中 `oe-bili-` 前缀的类名。
import '@/assets/bilibili.css';
// Tripo 模型抓取的浮动胶囊与面板，只命中 `oe-tripo-` 前缀的类名。
import '@/assets/tripo.css';
// 网盘直链解析的浮动入口与直链面板，只命中 `oe-pan-` 前缀的类名。
import '@/assets/panlink.css';

/**
 * 所有功能共用的内容脚本入口。
 *
 * 一个入口、匹配所有网站，具体跑哪些功能由 `features/registry.ts` 和用户设置
 * 决定 —— 新增功能不需要再声明内容脚本。
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  // 越早注入越好：抢在页面脚本之前注册事件监听器。
  runAt: 'document_start',
  // 弹窗、内嵌阅读器常把正文放在 iframe 里，一并处理。
  allFrames: true,
  matchAboutBlank: true,
  main() {
    startFeatureHost();
  },
});
