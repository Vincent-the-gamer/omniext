import type { FeatureContext, FeatureRuntime } from '@/features/types';
import { createElement } from '@/utils/dom';
import { isValidLocale, localeItem, readLocale, translate, type Locale } from '@/utils/i18n';
import { isPanHost, isPanPathSupported, providerForHost } from './hosts';
import {
  HOST_SOURCE,
  isPageEvent,
  type HostCommand,
  type ResolveResult,
  type ResolveTarget,
} from './protocol';
import { ROOT_ELEMENT_ID, createView, type PanViewHandle } from './view';

/** 页面侧脚本一直没回音时的等待上限。 */
const RESOLVE_TIMEOUT_MS = 25_000;

/**
 * 网盘页面多为 SPA，切换目录 / 视图后地址会变；隔一小段时间核对一次路径，
 * 在可用视图挂上入口、离开后移除。这里不监听页面 DOM。
 */
const SYNC_INTERVAL_MS = 1500;

const ROW_BUTTON_CLASS = 'oe-pan-row-btn';

/** 支持在文件行后面插入直链按钮的站点与行选择器。 */
const ROW_SELECTORS: Readonly<Record<string, string>> = {
  baidu: 'tr.nd-table__body-row',
};

interface PendingRequest {
  requestId: string;
  timer: number;
  button: HTMLButtonElement | null;
}

export function createPanlinkRuntime(context: FeatureContext): FeatureRuntime {
  const provider = providerForHost(context.hostname);
  const rowSelector = provider === null ? null : (ROW_SELECTORS[provider] ?? null);

  let active = false;
  let locale: Locale = 'en';
  let view: PanViewHandle | null = null;
  let syncTimer: number | null = null;
  let unwatchLocale: (() => void) | null = null;
  let requestCounter = 0;
  let pending: PendingRequest | null = null;

  let rowObserver: MutationObserver | null = null;
  let rowFrame: number | null = null;

  function isSupportedPage(): boolean {
    return isPanHost(context.hostname) && isPanPathSupported(location.hostname, location.pathname);
  }

  function send(command: HostCommand): void {
    window.postMessage(command, '*');
  }

  function clearPending(): void {
    if (pending === null) return;

    window.clearTimeout(pending.timer);
    if (pending.button !== null) pending.button.disabled = false;
    pending = null;
  }

  /**
   * 开始一次解析。传入 `target` 时只解析列表行上的那一个文件，否则解析页面
   * 当前勾选的文件。
   */
  function startResolve(
    target: ResolveTarget | null = null,
    button: HTMLButtonElement | null = null,
  ): void {
    if (!active || view === null) return;

    clearPending();
    view.open();
    view.setLoading(target !== null && target.name !== '' ? target.name : undefined);

    const requestId = `pan-${(requestCounter += 1)}`;
    const timer = window.setTimeout(() => {
      if (pending?.requestId !== requestId) return;

      if (pending.button !== null) pending.button.disabled = false;
      pending = null;
      view?.setFailure('bridge', '');
    }, RESOLVE_TIMEOUT_MS);

    if (button !== null) button.disabled = true;
    pending = { requestId, timer, button };

    const command: HostCommand =
      target === null
        ? { source: HOST_SOURCE, type: 'resolve', requestId }
        : { source: HOST_SOURCE, type: 'resolve', requestId, target };
    send(command);
  }

  function onPageEvent(event: MessageEvent): void {
    if (event.source !== window) return;
    if (!isPageEvent(event.data)) return;

    const message = event.data;
    if (pending === null || pending.requestId !== message.requestId) return;

    clearPending();

    const result: ResolveResult = message.result;
    if (result.ok) view?.setResult(result.items);
    else view?.setFailure(result.reason, result.detail ?? '');
  }

  function rowButtonLabel(): string {
    return translate(locale, 'pan-row-action');
  }

  function rowButtonTitle(): string {
    return translate(locale, 'pan-row-action-title');
  }

  function rowName(row: Element): string {
    const title = row.querySelector('.nd-list-name__title-text');
    return (title?.getAttribute('title') ?? title?.textContent ?? '').trim();
  }

  function relabelRowButtons(): void {
    for (const button of document.querySelectorAll<HTMLButtonElement>(`.${ROW_BUTTON_CLASS}`)) {
      button.textContent = rowButtonLabel();
      button.title = rowButtonTitle();
    }
  }

  function createRowButton(row: HTMLElement): void {
    const id = row.getAttribute('data-id');
    if (id === null || id === '') return;

    // 文件名文字所在容器（新版百度网盘的 `.nd-list-name`）里紧跟在文件名后面；
    // 找不到标题节点时跳过这一行，不往不确定的位置插按钮。
    const title = row.querySelector('.nd-list-name__title-text');
    const container = title?.parentElement ?? row.querySelector('.nd-list-name');
    if (container === null) return;

    const button = createElement('button', ROW_BUTTON_CLASS);
    button.type = 'button';
    button.dataset.oePanRow = '1';
    button.textContent = rowButtonLabel();
    button.title = rowButtonTitle();
    button.setAttribute('aria-label', rowButtonTitle());

    const stop = (event: Event): void => {
      event.stopPropagation();
    };
    button.addEventListener('pointerdown', stop);
    button.addEventListener('mousedown', stop);
    button.addEventListener('dblclick', stop);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();

      // 虚拟列表会复用 <tr>，点击时再读一次当前行的标识与文件名。
      const currentId = row.getAttribute('data-id');
      if (currentId === null || currentId === '') return;

      startResolve({ id: currentId, name: rowName(row) }, button);
    });

    container.append(button);
  }

  function scanRowButtons(): void {
    if (!active || view === null || rowSelector === null || !isSupportedPage()) return;

    for (const row of document.querySelectorAll(rowSelector)) {
      if (!(row instanceof HTMLElement)) continue;
      if (row.querySelector(`.${ROW_BUTTON_CLASS}`) !== null) continue;
      createRowButton(row);
    }
  }

  function removeRowButtons(): void {
    for (const button of document.querySelectorAll(`.${ROW_BUTTON_CLASS}`)) button.remove();
  }

  function scheduleRowScan(): void {
    if (rowFrame !== null || rowSelector === null) return;

    rowFrame = window.requestAnimationFrame(() => {
      rowFrame = null;
      scanRowButtons();
    });
  }

  function installRowObserver(): void {
    if (rowObserver !== null || rowSelector === null || !active) return;

    const root = document.documentElement;
    if (root === null) {
      document.addEventListener('DOMContentLoaded', installRowObserver, { once: true });
      return;
    }

    rowObserver = new MutationObserver(scheduleRowScan);
    rowObserver.observe(root, { childList: true, subtree: true });
  }

  function stopRowObserver(): void {
    rowObserver?.disconnect();
    rowObserver = null;

    if (rowFrame !== null) {
      window.cancelAnimationFrame(rowFrame);
      rowFrame = null;
    }
  }

  function removeStaleRoot(): void {
    for (const node of document.querySelectorAll(`#${ROOT_ELEMENT_ID}`)) node.remove();
  }

  function mountView(): void {
    removeStaleRoot();

    const handle = createView({ locale, onResolve: () => startResolve() });
    view = handle;
    (document.body ?? document.documentElement).append(handle.element);
    if (rowSelector !== null) installRowObserver();
  }

  function unmountView(): void {
    clearPending();
    removeRowButtons();

    if (view === null) return;
    view.destroy();
    view = null;
  }

  function sync(): void {
    if (!active) return;

    if (!isSupportedPage()) {
      unmountView();
      return;
    }

    if (view === null) mountView();

    // The page may replace <body> while navigating; keep the root attached.
    const parent = document.body ?? document.documentElement;
    if (view !== null && !view.element.isConnected) parent.append(view.element);

    scanRowButtons();
  }

  return {
    activate() {
      if (active) return;
      // 只处理顶层框架：网盘页面嵌在 iframe 里时由顶层页面负责入口。
      if (window.top !== window) return;
      if (!isPanHost(context.hostname)) return;

      active = true;
      window.addEventListener('message', onPageEvent);
      sync();
      syncTimer = window.setInterval(sync, SYNC_INTERVAL_MS);
      if (rowSelector !== null) installRowObserver();

      void readLocale().then((value) => {
        if (!active) return;

        locale = value;
        view?.applyLocale(locale);
        relabelRowButtons();
      });

      unwatchLocale = localeItem.watch((value) => {
        if (!active || !isValidLocale(value)) return;

        locale = value;
        view?.applyLocale(locale);
        relabelRowButtons();
      });
    },
    deactivate() {
      if (!active) return;

      active = false;
      clearPending();
      window.removeEventListener('message', onPageEvent);

      unwatchLocale?.();
      unwatchLocale = null;

      if (syncTimer !== null) {
        window.clearInterval(syncTimer);
        syncTimer = null;
      }

      stopRowObserver();
      unmountView();
    },
  };
}
