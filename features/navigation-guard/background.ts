import { browser } from '#imports';
import type { FeatureSettings } from '@/utils/feature-settings';
import { planNavigationGuard, type NavigationGuardRegistration } from './registration';

const SCRIPT_ID = 'omniext-navigation-guard';
const SCRIPT_FILE = 'navigation-guard.js';
const INJECTION_FILE = '/navigation-guard.js';

let queue: Promise<void> = Promise.resolve();

function syncRegistration(plan: NavigationGuardRegistration | null): void {
  queue = queue
    .catch(() => undefined)
    .then(async () => {
      const scripting = browser.scripting;
      if (!scripting?.registerContentScripts) return;

      const existing = (await scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] }))[0];

      if (!plan) {
        if (existing) await scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
        return;
      }

      const script = {
        id: SCRIPT_ID,
        matches: plan.matches,
        // updateContentScripts 会保留未传入的字段，所以必须显式清空旧排除项。
        excludeMatches: plan.excludeMatches ?? [],
        js: [SCRIPT_FILE],
        runAt: 'document_start' as const,
        allFrames: true,
        world: 'MAIN' as const,
        persistAcrossSessions: true,
      };

      if (existing) await scripting.updateContentScripts([script]);
      else await scripting.registerContentScripts([script]);
    })
    .catch((error) => {
      console.warn('[Omniext] Failed to update navigation guard content script:', error);
    });
}

/** 由后台在启动和设置变化时调用，维护按域名匹配的 MAIN world 守卫脚本。 */
export function applyNavigationGuardBackground(settings: FeatureSettings): Promise<void> {
  syncRegistration(planNavigationGuard(settings));
  return queue;
}

/** 给已经打开的标签页 / 框架补注入守卫脚本。 */
export async function injectNavigationGuard(tabId: number, frameId: number): Promise<void> {
  const scripting = browser.scripting;
  if (!scripting?.executeScript) return;
  try {
    await scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: [INJECTION_FILE],
      world: 'MAIN',
    });
  } catch {
    // 受限页面（浏览器内置页面、已关闭的框架等）无法注入，忽略即可。
  }
}
