import { injectNavigationGuard } from '@/features/navigation-guard/background';
import { isNavigationGuardInjectRequest } from '@/features/navigation-guard/protocol';
import { features } from '@/features/registry';
import {
  featureSettings,
  isFeatureActive,
  normalizeSettings,
  readFeatureSettings,
} from '@/utils/feature-settings';
import { isBrowserStateRequest } from '@/utils/messaging';

function hostnameOf(url: string | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export default defineBackground(() => {
  // 跨页面的后台逻辑（右键菜单、定时任务、通知等）放在这里；
  // 与具体功能相关的代码请放到 `features/<id>/` 中。
  //
  // 部分功能需要改动浏览器全局设置（例如 WebRTC 的 IP 处理策略）。
  // 后台在启动时应用一次，之后每次设置变化都重新应用，保证开关与
  // 浏览器策略始终一致，也不会被其它页面的改动丢掉。
  for (const feature of features) {
    const apply = feature.applySettings;
    const sync = feature.applyBackground;
    if (!apply && !sync) continue;

    const run = (value: unknown) => {
      const settings = normalizeSettings(value, feature);
      if (apply) {
        try {
          apply(settings);
        } catch (error) {
          console.error(`[Omniext] Failed to apply settings for ${feature.id}:`, error);
        }
      }
      if (sync) {
        void Promise.resolve(sync(settings)).catch((error) => {
          console.error(`[Omniext] Failed to sync settings for ${feature.id}:`, error);
        });
      }
    };

    const item = featureSettings(feature);
    item.watch(run);
    void readFeatureSettings(feature)
      .then(run)
      .catch((error) => {
        console.error(`[Omniext] Failed to read settings for ${feature.id}:`, error);
      });
  }

  // 界面（弹窗 / 设置页）询问全局功能的真实状态时，由后台回答：
  // 浏览器 API 在扩展页面里不一定可用，后台进程里则一定可用（前提是
  // manifest 声明了对应的权限），而且后台才知道自己实际写入了什么。
  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (isNavigationGuardInjectRequest(message)) {
      const tabId = sender.tab?.id;
      const frameId = sender.frameId;
      if (tabId === undefined || frameId === undefined) return;

      const feature = features.find((item) => item.id === 'navigation-guard');
      if (!feature) return;

      void readFeatureSettings(feature)
        .then((settings) => {
          if (!isFeatureActive(settings, hostnameOf(sender.url))) return;
          return injectNavigationGuard(tabId, frameId);
        })
        .catch(() => {
          // 标签页已关闭或权限不足时忽略。
        });
      return;
    }

    if (!isBrowserStateRequest(message)) return;

    const feature = features.find(
      (item) => item.id === (message as { featureId: string }).featureId,
    );
    const read = feature?.readBrowserState;

    if (!read) {
      sendResponse({ supported: false, values: {}, error: 'no state reader' });
      return;
    }

    void read()
      .then(sendResponse)
      .catch((error) =>
        sendResponse({
          supported: false,
          values: {},
          error: error instanceof Error ? error.message : String(error),
        }),
      );

    // 返回 true 表示 sendResponse 会异步调用。
    return true;
  });
});
