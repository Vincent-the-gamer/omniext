import { defineConfig } from 'wxt';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-vue'],
  manifest: {
    name: 'Omniext',
    description: 'Omnipotent browser extension.',
    permissions: ['storage', 'privacy', 'scripting'],
    // 动态登记 / 补注入导航守卫脚本需要访问所有站点的权限。
    host_permissions: ['<all_urls>'],
    // 内容脚本要把产品图标放进页面顶栏；页面侧的请求必须显式声明。
    web_accessible_resources: [
      {
        resources: ['icon/32.png'],
        matches: ['<all_urls>'],
      },
      // 仓库文件图标要把 Material 图标画进页面（背景图 / <img>），
      // 页面侧必须被允许读取这些文件，否则会被当成跨源资源拦掉。
      {
        resources: ['material-icons/*.svg'],
        matches: ['<all_urls>'],
      },
      // B 站直链下载要在页面自己的环境里读播放信息、请求视频 CDN，
      // 脚本只暴露给 www.bilibili.com，其它站点拿不到。
      {
        resources: ['bilibili-page.js'],
        matches: ['*://www.bilibili.com/*'],
      },
    ],
  },
});
