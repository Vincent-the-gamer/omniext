/**
 * 页面侧脚本（MAIN world）：在页面自己的环境里读取选中的文件、登录令牌与
 * Cookie，并调用各网盘网页使用的接口解析直链。
 *
 * 内容脚本通过 `window.postMessage` 发指令、收结果；两边只处理带各自
 * `source` 标记的消息。
 */

import { providerForHost } from '../hosts';
import {
  PAGE_SOURCE,
  fail,
  isHostCommand,
  type PageEvent,
  type ResolveResult,
} from '../protocol';
import { resolveForProvider } from './providers';

type BridgeWindow = Window & { __omniextPanBridge?: boolean };

function describeError(error: unknown): ResolveResult {
  if (error instanceof DOMException && error.name === 'AbortError') return fail('timeout');
  return fail('failed', error instanceof Error ? error.message : String(error));
}

/** 装上解析指令监听；重复注入时直接忽略。 */
export function installPanBridge(): void {
  const page = window as BridgeWindow;
  if (page.__omniextPanBridge === true) return;

  const provider = providerForHost(location.hostname);
  if (provider === null) return;

  page.__omniextPanBridge = true;

  window.addEventListener('message', (event: MessageEvent) => {
    // 只接受本窗口的消息，页面里嵌的 iframe 发来的指令一律忽略。
    if (event.source !== window) return;

    const command = event.data;
    if (!isHostCommand(command)) return;

    void resolveForProvider(provider, command.target)
      .catch(describeError)
      .then((result) => {
        const reply: PageEvent = {
          source: PAGE_SOURCE,
          type: 'result',
          requestId: command.requestId,
          result,
        };
        window.postMessage(reply, '*');
      });
  });
}
