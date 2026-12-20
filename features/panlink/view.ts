/**
 * 网盘直链解析的界面：右下角浮动入口 + 直链面板。
 *
 * 两个元素都放在一个 fixed 根节点里，不往页面自己的 DOM 里插入节点；类名统一
 * 用 `oe-pan-` 前缀，密码页面也不会命中。面板只列出可复制的直链，不提供跳转
 * 下载工具或自动下载的入口。
 */

import { copyText, createElement, flashLabel, formatBytes } from '@/utils/dom';
import { translate, type Locale } from '@/utils/i18n';
import type { FailureReason, ResolvedLink } from './protocol';

/** 固定 id，扩展重新加载后用它清掉上一个实例留下的根节点。 */
export const ROOT_ELEMENT_ID = 'omniext-panlink-root';

export interface PanViewOptions {
  locale: Locale;
  /** 用户点击入口或“重新解析”时调用；调用方负责发解析指令。 */
  onResolve(): void;
}

export interface PanViewHandle {
  /** 根节点；由调用方挂到 document 上。 */
  element: HTMLElement;
  /** 展开直链面板。 */
  open(): void;
  applyLocale(locale: Locale): void;
  setLoading(label?: string): void;
  setResult(items: readonly ResolvedLink[]): void;
  setFailure(reason: FailureReason, detail: string): void;
  destroy(): void;
}

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading'; label?: string }
  | { kind: 'result'; items: readonly ResolvedLink[] }
  | { kind: 'error'; reason: FailureReason; detail: string };

export function createView(options: PanViewOptions): PanViewHandle {
  let locale = options.locale;
  let state: ViewState = { kind: 'idle' };
  let expanded = false;
  let destroyed = false;

  const root = createElement('div', 'oe-pan-root');
  root.id = ROOT_ELEMENT_ID;

  const panel = createElement('div', 'oe-pan-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.style.display = 'none';

  const head = createElement('div', 'oe-pan-panel__head');
  const title = createElement('span', 'oe-pan-panel__title');
  const meta = createElement('span', 'oe-pan-panel__meta');
  const close = createElement('button', 'oe-pan-panel__close');
  close.type = 'button';
  close.innerHTML =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
  close.addEventListener('click', () => setExpanded(false));
  head.append(title, meta, close);

  const body = createElement('div', 'oe-pan-panel__body');

  const foot = createElement('div', 'oe-pan-panel__foot');
  const actions = createElement('div', 'oe-pan-panel__actions');
  const resolveButton = createElement('button', 'oe-pan-btn');
  resolveButton.type = 'button';
  resolveButton.addEventListener('click', () => options.onResolve());
  const copyAllButton = createElement('button', 'oe-pan-btn oe-pan-btn--primary');
  copyAllButton.type = 'button';
  copyAllButton.addEventListener('click', () => {
    if (state.kind !== 'result' || state.items.length === 0) return;

    const text = state.items.map((item) => item.url).join('\n');
    void copyText(text).then((copied) => {
      flashLabel(
        copyAllButton,
        translate(locale, copied ? 'pan-copied' : 'pan-copy-failed'),
        translate(locale, 'pan-copy-all'),
      );
    });
  });
  actions.append(resolveButton, copyAllButton);

  const note = createElement('p', 'oe-pan-panel__note');
  foot.append(actions, note);

  panel.append(head, body, foot);

  const capsule = createElement('button', 'oe-pan-cap');
  capsule.type = 'button';
  capsule.setAttribute('aria-controls', ROOT_ELEMENT_ID);
  capsule.setAttribute('aria-expanded', 'false');

  const capsuleIcon = createElement('span', 'oe-pan-cap__icon');
  capsuleIcon.setAttribute('aria-hidden', 'true');
  capsuleIcon.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';
  const capsuleText = createElement('span', 'oe-pan-cap__text');
  capsule.append(capsuleIcon, capsuleText);

  root.append(panel, capsule);

  function stateMessage(message: string, key: string): HTMLElement {
    return createElement('p', `oe-pan-panel__message${key === '' ? '' : ` ${key}`}`, message);
  }

  function createRow(item: ResolvedLink): HTMLElement {
    const row = createElement('div', 'oe-pan-row');
    const rowHead = createElement('div', 'oe-pan-row__head');

    const name = createElement('span', 'oe-pan-row__name', item.name || '—');
    name.title = item.name;
    rowHead.append(name);

    if (item.size > 0) {
      rowHead.append(createElement('span', 'oe-pan-row__size', formatBytes(item.size)));
    }

    const copy = createElement('button', 'oe-pan-btn oe-pan-btn--small');
    copy.type = 'button';
    copy.textContent = translate(locale, 'pan-copy');
    copy.addEventListener('click', () => {
      void copyText(item.url).then((copied) => {
        flashLabel(
          copy,
          translate(locale, copied ? 'pan-copied' : 'pan-copy-failed'),
          translate(locale, 'pan-copy'),
        );
      });
    });
    rowHead.append(copy);

    const link = createElement('div', 'oe-pan-row__link', item.url);
    link.tabIndex = 0;
    link.setAttribute('role', 'textbox');
    link.setAttribute('aria-readonly', 'true');

    row.append(rowHead, link);
    return row;
  }

  function renderBody(): void {
    body.replaceChildren();

    if (state.kind === 'idle') {
      body.append(stateMessage(translate(locale, 'pan-loading'), ''));
      return;
    }

    if (state.kind === 'loading') {
      const message =
        state.label !== undefined && state.label !== ''
          ? translate(locale, 'pan-loading-file', { name: state.label })
          : translate(locale, 'pan-loading');
      body.append(stateMessage(message, ''));
      return;
    }

    if (state.kind === 'error') {
      let message = translate(locale, `pan-reason-${state.reason}`);
      if (state.detail !== '') {
        message = translate(locale, 'pan-reason-detail', { message, detail: state.detail });
      }

      const paragraph = stateMessage(
        message,
        'oe-pan-panel__message--error',
      );
      paragraph.setAttribute('role', 'alert');
      body.append(paragraph);
      return;
    }

    if (state.items.length === 0) {
      body.append(stateMessage(translate(locale, 'pan-empty'), ''));
      return;
    }

    for (const item of state.items) body.append(createRow(item));
  }

  function renderMeta(): void {
    if (state.kind === 'result' && state.items.length > 0) {
      meta.hidden = false;
      meta.textContent = translate(locale, 'pan-count', { count: state.items.length });
      return;
    }

    meta.hidden = true;
    meta.textContent = '';
  }

  function renderActions(): void {
    const loading = state.kind === 'loading';
    resolveButton.disabled = loading;
    resolveButton.textContent = translate(locale, loading ? 'pan-resolving' : 'pan-resolve');

    const hasLinks = state.kind === 'result' && state.items.length > 0;
    copyAllButton.disabled = !hasLinks;
    copyAllButton.textContent = translate(locale, 'pan-copy-all');
  }

  function renderStatic(): void {
    title.textContent = translate(locale, 'pan-panel-title');
    panel.setAttribute('aria-label', translate(locale, 'pan-panel-title'));
    close.setAttribute('aria-label', translate(locale, 'pan-close'));
    close.title = translate(locale, 'pan-close');

    capsuleText.textContent = translate(locale, 'pan-entry');
    capsule.title = translate(locale, 'pan-cap-title');
    capsule.setAttribute('aria-label', translate(locale, 'pan-cap-title'));

    note.textContent = translate(locale, 'pan-note');
  }

  function render(): void {
    renderStatic();
    renderMeta();
    renderBody();
    renderActions();
  }

  function setExpanded(next: boolean): void {
    expanded = next;
    panel.style.display = next ? 'flex' : 'none';
    capsule.classList.toggle('oe-pan-cap--on', next);
    capsule.setAttribute('aria-expanded', String(next));
  }

  capsule.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (expanded) {
      setExpanded(false);
      return;
    }

    setExpanded(true);
    options.onResolve();
  });

  // Keep clicks and key presses inside the widget from reaching the page.
  const stopPropagation = (event: Event): void => {
    event.stopPropagation();
  };
  root.addEventListener('pointerdown', stopPropagation);
  root.addEventListener('click', stopPropagation);
  root.addEventListener('keydown', stopPropagation);

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && expanded) setExpanded(false);
  };
  document.addEventListener('keydown', onDocumentKeyDown, true);

  render();

  return {
    element: root,
    open() {
      setExpanded(true);
    },
    applyLocale(next) {
      locale = next;
      render();
    },
    setLoading(label) {
      state = label === undefined ? { kind: 'loading' } : { kind: 'loading', label };
      render();
    },
    setResult(items) {
      state = { kind: 'result', items: [...items] };
      render();
    },
    setFailure(reason, detail) {
      state = { kind: 'error', reason, detail };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      root.remove();
    },
  };
}
