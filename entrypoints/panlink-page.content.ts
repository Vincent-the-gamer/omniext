import { defineContentScript } from '#imports';
import { installPanBridge } from '@/features/panlink/page/bridge';

/**
 * 网盘直链解析的页面侧脚本（MAIN world）。
 *
 * 选中文件、登录令牌、Cookie 与网盘接口都只在页面自己的 JavaScript 环境里
 * 可用，因此由这个脚本读取页面状态并发起请求；隔离世界的内容脚本只负责
 * 渲染浮动入口与直链面板。只在支持的网盘域名注入，其它站点不加载。
 */
export default defineContentScript({
  matches: [
    '*://pan.baidu.com/*',
    '*://yun.baidu.com/*',
    '*://www.aliyundrive.com/*',
    '*://aliyundrive.com/*',
    '*://www.alipan.com/*',
    '*://alipan.com/*',
    '*://cloud.189.cn/*',
    '*://pan.xunlei.com/*',
    '*://pan.quark.cn/*',
    '*://yun.139.com/*',
    '*://caiyun.139.com/*',
  ],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    installPanBridge();
  },
});
