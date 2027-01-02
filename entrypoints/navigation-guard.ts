import { defineUnlistedScript } from '#imports';
import { installNavigationGuard } from '@/features/navigation-guard/guard';

/**
 * 导航守卫的页面侧脚本（MAIN world）。
 *
 * 由后台通过 scripting.registerContentScripts 按域名规则动态登记，在匹配页面
 * 的 document_start 注入；也用于已打开标签页的实时补注入。脚本不依赖扩展
 * API，补丁必须装在页面自己的 window 上才能拦住页面脚本的跳转与弹窗。
 */
export default defineUnlistedScript(() => {
  installNavigationGuard();
});
