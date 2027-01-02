/** 隔离世界内容脚本与 MAIN world 守卫之间的通知。 */
export const GUARD_HOST_SOURCE = 'omniext:navigation-guard-host';

export interface GuardStateMessage {
  source: typeof GUARD_HOST_SOURCE;
  active: boolean;
}

export function isGuardStateMessage(value: unknown): value is GuardStateMessage {
  if (typeof value !== 'object' || value === null) return false;
  if (!('source' in value) || !('active' in value)) return false;
  return value.source === GUARD_HOST_SOURCE && typeof value.active === 'boolean';
}

/**
 * 内容脚本请求后台把守卫脚本注入当前框架。
 *
 * 动态注册的内容脚本只在下次导航时注入；已经打开的标签页（或者域名规则
 * 无法写成 match pattern 的情况）由后台立即注入，保证开关和规则实时生效。
 */
export const NAVIGATION_GUARD_INJECT_MESSAGE = 'omniext:navigation-guard-inject';

export interface NavigationGuardInjectRequest {
  type: typeof NAVIGATION_GUARD_INJECT_MESSAGE;
}

export function isNavigationGuardInjectRequest(
  value: unknown,
): value is NavigationGuardInjectRequest {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === NAVIGATION_GUARD_INJECT_MESSAGE
  );
}
