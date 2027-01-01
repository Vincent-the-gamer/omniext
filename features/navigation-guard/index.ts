import type { FeatureDefinition } from '@/features/types';
import { applyNavigationGuardBackground } from './background';
import { createNavigationGuardRuntime } from './runtime';

/**
 * 导航守卫：在用户指定的网站上拦截脚本发起的自动跳转、弹窗和伪造点击。
 *
 * 守卫脚本需要运行在页面自己的 JavaScript 环境里，并且必须抢在页面脚本之前
 * 注入；后台按域名规则把脚本登记成 MAIN world 的 document_start 内容脚本。
 */
const navigationGuard: FeatureDefinition = {
  id: 'navigation-guard',
  name: {
    en: 'Block automatic redirects and popups',
    zh: '拦截自动跳转与弹窗',
  },
  icon: '🛡️',
  description: {
    en: 'Stops sites you choose from navigating, opening new pages or firing synthetic clicks on their own.',
    zh: '阻止指定网站私自点击、跳转或打开新页面。',
  },
  details: [
    {
      en: 'Only runs on domains selected by this feature’s scope and domain rules. Other sites are untouched.',
      zh: '只在功能的作用范围和域名规则命中的网站上生效，其它网站不受影响。',
    },
    {
      en: 'Blocks script-initiated page navigations (location changes, meta refresh, programmatic form submits) unless they come from a real click on a link or form. Programmatic clicks on links and submit controls are dropped.',
      zh: '拦截脚本发起的页面跳转（修改 location、meta 刷新、脚本提交表单），只放行用户真实点击链接或表单产生的跳转；脚本伪造的链接/提交按钮点击会被丢弃。',
    },
    {
      en: 'Blocks window.open from page scripts. Real links with target="_blank" still work.',
      zh: '拦截页面脚本调用 window.open；用户真实点击带 target="_blank" 的链接仍可正常打开。',
    },
    {
      en: 'Same-document routing (hash changes, History API) and browser back/forward are left alone.',
      zh: '页内路由（hash、History API）和浏览器前进/后退不受影响。',
    },
    {
      en: 'Server-side redirects (HTTP 3xx or Refresh headers) happen before any page script runs and cannot be stopped by the extension. Scripts hidden in cross-origin iframes that were not injected are out of reach too.',
      zh: '服务器下发的重定向（HTTP 3xx 或 Refresh 响应头）发生在页面脚本之前，扩展无法拦截；未注入守卫的跨域 iframe 脚本也无法拦截。',
    },
    {
      en: 'Some sites use script navigation or window.open for legitimate flows; turn this feature off for those sites if they break.',
      zh: '有些网站会用脚本跳转或 window.open 完成正常流程，若影响使用请对该站点关闭此功能。',
    },
  ],
  defaultEnabled: false,
  applyBackground: applyNavigationGuardBackground,
  createRuntime: createNavigationGuardRuntime,
};

export default navigationGuard;
