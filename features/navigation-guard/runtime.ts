import { browser } from '#imports';
import type { FeatureRuntime } from '@/features/types';
import {
  GUARD_HOST_SOURCE,
  NAVIGATION_GUARD_INJECT_MESSAGE,
} from './protocol';

export function createNavigationGuardRuntime(): FeatureRuntime {
  let active = false;

  function publish(state: boolean): void {
    window.postMessage({ source: GUARD_HOST_SOURCE, active: state }, '*');
  }

  return {
    activate() {
      if (active) return;
      active = true;
      publish(true);
      // 已打开的标签页不会重新跑动态注册的内容脚本，请后台立即注入。
      void browser.runtime
        .sendMessage({ type: NAVIGATION_GUARD_INJECT_MESSAGE })
        .catch(() => {
          // 后台不可用（例如扩展正在更新）时忽略，下次导航仍会由动态脚本接管。
        });
    },
    deactivate() {
      if (!active) return;
      active = false;
      publish(false);
    },
  };
}
