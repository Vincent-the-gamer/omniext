/**
 * Tripo model capture: the floating capsule and its panel.
 *
 * Both live in a single fixed-position root so the page's own DOM is never
 * modified, and every class name carries an `oe-tripo-` prefix. The view only
 * renders metadata; captured blobs and downloads stay in the page script.
 */

import { createElement, formatBytes } from '@/utils/dom';
import { translate, type Locale, type Vars } from '@/utils/i18n';
import type { CaptureItem } from './protocol';

/** Fixed id so a stale root from a reloaded extension can be removed. */
export const ROOT_ELEMENT_ID = 'omniext-tripo-root';

const PANEL_ELEMENT_ID = 'omniext-tripo-panel';
const EDGE_MARGIN = 8;
const DRAG_THRESHOLD = 6;

export interface TripoViewOptions {
  locale: Locale;
  onDownload: (id: string) => void;
  onZip: () => void;
  onClear: () => void;
  /** Called after a drag, so the position can be persisted. */
  onMove: (position: { x: number; y: number }) => void;
}

export interface TripoViewHandle {
  /** Root element; the caller attaches it to the document. */
  element: HTMLElement;
  setState(items: readonly CaptureItem[], bytes: number): void;
  setNotice(key: string, vars?: Vars): void;
  setZipProgress(done: number, total: number): void;
  setBusy(busy: boolean): void;
  setPosition(x: number, y: number): void;
  applyLocale(locale: Locale): void;
  destroy(): void;
}

interface NoticeState {
  key: string;
  vars?: Vars;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

export function createView(options: TripoViewOptions): TripoViewHandle {
  let locale = options.locale;
  let items: readonly CaptureItem[] = [];
  let totalBytes = 0;
  let busy = false;
  let notice: NoticeState | null = null;
  let previousCount = 0;
  let expanded = false;
  let destroyed = false;
  let positioned = false;
  let positionX = 0;
  let positionY = 0;
  let drag: DragState | null = null;

  const root = createElement('div', 'oe-tripo-root');
  root.id = ROOT_ELEMENT_ID;

  const panel = createElement('div', 'oe-tripo-panel');
  panel.id = PANEL_ELEMENT_ID;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.style.display = 'none';

  const head = createElement('div', 'oe-tripo-panel__head');
  const title = createElement('span', 'oe-tripo-panel__title');
  const total = createElement('span', 'oe-tripo-panel__total');
  const close = createElement('button', 'oe-tripo-panel__close');
  close.type = 'button';
  close.innerHTML =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
  close.addEventListener('click', () => setExpanded(false));
  head.append(title, total, close);

  const list = createElement('div', 'oe-tripo-panel__list');

  const foot = createElement('div', 'oe-tripo-panel__foot');
  const zip = createElement('button', 'oe-tripo-btn oe-tripo-btn--primary');
  zip.type = 'button';
  zip.addEventListener('click', () => options.onZip());
  const clear = createElement('button', 'oe-tripo-btn');
  clear.type = 'button';
  clear.addEventListener('click', () => options.onClear());
  foot.append(zip, clear);

  const status = createElement('p', 'oe-tripo-panel__status');
  status.hidden = true;
  const hint = createElement('p', 'oe-tripo-panel__note');

  panel.append(head, list, foot, status, hint);

  const capsule = createElement('button', 'oe-tripo-cap');
  capsule.type = 'button';
  capsule.setAttribute('aria-controls', PANEL_ELEMENT_ID);
  capsule.setAttribute('aria-expanded', 'false');
  const capsuleIcon = createElement('span', 'oe-tripo-cap__icon');
  capsuleIcon.setAttribute('aria-hidden', 'true');
  capsuleIcon.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><path d="m7 10 5 5 5-5"></path><path d="M12 15V3"></path></svg>';
  const capsuleText = createElement('span', 'oe-tripo-cap__text');
  const badge = createElement('span', 'oe-tripo-badge', '0');
  capsule.append(capsuleIcon, capsuleText, badge);

  root.append(panel, capsule);

  function place(x: number, y: number): void {
    const width = capsule.offsetWidth || 150;
    const height = capsule.offsetHeight || 36;

    positionX = Math.max(EDGE_MARGIN, Math.min(window.innerWidth - width - EDGE_MARGIN, x));
    positionY = Math.max(EDGE_MARGIN, Math.min(window.innerHeight - height - EDGE_MARGIN, y));

    root.style.left = `${Math.round(positionX)}px`;
    root.style.top = `${Math.round(positionY)}px`;

    if (expanded) layoutPanel();
  }

  function layoutPanel(): void {
    const anchor = capsule.getBoundingClientRect();
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;

    const left = Math.max(
      EDGE_MARGIN,
      Math.min(window.innerWidth - width - EDGE_MARGIN, anchor.right - width),
    );
    const above = anchor.top - height - EDGE_MARGIN;
    const top =
      above >= EDGE_MARGIN
        ? above
        : Math.min(
            Math.max(EDGE_MARGIN, window.innerHeight - height - EDGE_MARGIN),
            anchor.bottom + EDGE_MARGIN,
          );

    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(Math.max(EDGE_MARGIN, top))}px`;
  }

  function setExpanded(next: boolean): void {
    if (expanded === next) {
      if (next) layoutPanel();
      return;
    }

    expanded = next;
    panel.style.display = next ? 'flex' : 'none';
    capsule.classList.toggle('oe-tripo-cap--on', next);
    capsule.setAttribute('aria-expanded', String(next));

    if (next) layoutPanel();
  }

  function renderNotice(): void {
    if (notice === null) {
      status.hidden = true;
      status.textContent = '';
      return;
    }

    status.hidden = false;
    status.textContent = translate(locale, notice.key, notice.vars);
  }

  function renderCounters(): void {
    total.textContent = translate(locale, 'tripo-total', {
      count: items.length,
      size: formatBytes(totalBytes),
    });
    badge.textContent = String(items.length);

    const inactive = items.length === 0 || busy;
    zip.disabled = inactive;
    clear.disabled = inactive;
  }

  function detailText(item: CaptureItem): string {
    const kind = translate(locale, item.kind === 'model' ? 'tripo-model' : 'tripo-resource');
    const time = new Date(item.time).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US');

    return `${kind} · ${formatBytes(item.size)} · ${time}`;
  }

  function createRow(item: CaptureItem): HTMLElement {
    const row = createElement('div', 'oe-tripo-row');
    const info = createElement('div', 'oe-tripo-row__info');
    const name = createElement('span', 'oe-tripo-row__name', item.name);
    name.title = item.name;

    const detail = createElement('span', 'oe-tripo-row__detail', detailText(item));
    detail.title = item.label;

    const button = createElement('button', 'oe-tripo-btn oe-tripo-btn--primary');
    button.type = 'button';
    button.textContent = translate(locale, 'tripo-download');
    button.disabled = busy;
    button.addEventListener('click', () => options.onDownload(item.id));

    info.append(name, detail);
    row.append(info, button);
    return row;
  }

  function renderList(): void {
    list.replaceChildren();

    if (items.length === 0) {
      list.append(createElement('p', 'oe-tripo-panel__empty', translate(locale, 'tripo-empty')));
      return;
    }

    for (const item of items) list.append(createRow(item));
  }

  function pulse(): void {
    capsule.classList.remove('oe-tripo-cap--pulse');
    // Force a reflow so the animation can replay on the next capture.
    void capsule.offsetWidth;
    capsule.classList.add('oe-tripo-cap--pulse');
  }

  function applyStaticText(): void {
    title.textContent = translate(locale, 'tripo-panel-title');
    close.setAttribute('aria-label', translate(locale, 'tripo-close'));
    close.title = translate(locale, 'tripo-close');
    panel.setAttribute('aria-label', translate(locale, 'tripo-panel-title'));

    capsuleText.textContent = translate(locale, 'tripo-entry');
    capsule.title = translate(locale, 'tripo-cap-title');

    zip.textContent = translate(locale, 'tripo-zip');
    clear.textContent = translate(locale, 'tripo-clear');
    hint.textContent = translate(locale, 'tripo-hint');
  }

  // Keep clicks and shortcuts inside the panel from reaching the page.
  const stopPropagation = (event: Event): void => {
    event.stopPropagation();
  };
  root.addEventListener('pointerdown', stopPropagation);
  root.addEventListener('click', stopPropagation);
  root.addEventListener('keydown', stopPropagation);

  capsule.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: positionX,
      originY: positionY,
      moved: false,
    };

    try {
      capsule.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    capsule.classList.add('oe-tripo-cap--dragging');
  });

  capsule.addEventListener('pointermove', (event) => {
    if (drag === null || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) drag.moved = true;
    if (!drag.moved) return;

    place(drag.originX + dx, drag.originY + dy);
  });

  function finishDrag(event: PointerEvent, allowToggle: boolean): void {
    if (drag === null || drag.pointerId !== event.pointerId) return;

    const moved = drag.moved;
    drag = null;
    capsule.classList.remove('oe-tripo-cap--dragging');
    if (!allowToggle) return;

    if (moved) options.onMove({ x: Math.round(positionX), y: Math.round(positionY) });
    else setExpanded(!expanded);
  }

  capsule.addEventListener('pointerup', (event) => finishDrag(event, true));
  capsule.addEventListener('pointercancel', (event) => finishDrag(event, false));
  capsule.addEventListener('lostpointercapture', () => {
    drag = null;
    capsule.classList.remove('oe-tripo-cap--dragging');
  });

  capsule.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;

    event.preventDefault();
    setExpanded(!expanded);
  });

  const onDocumentPointerDown = (event: PointerEvent): void => {
    if (!expanded) return;

    const target = event.target;
    if (target instanceof Node && root.contains(target)) return;

    setExpanded(false);
  };

  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && expanded) setExpanded(false);
  };

  const onWindowResize = (): void => place(positionX, positionY);

  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  window.addEventListener('resize', onWindowResize);

  // The view is attached after creation; measure the capsule on the next frame.
  window.requestAnimationFrame(() => {
    if (destroyed || positioned) return;

    positioned = true;
    place(
      window.innerWidth - (capsule.offsetWidth || 150) - EDGE_MARGIN,
      window.innerHeight - (capsule.offsetHeight || 36) - EDGE_MARGIN,
    );
  });

  applyStaticText();
  renderNotice();
  renderCounters();
  renderList();

  return {
    element: root,
    setState(nextItems, nextBytes) {
      items = nextItems;
      totalBytes = nextBytes;
      renderCounters();
      renderList();

      if (nextItems.length > previousCount) pulse();
      previousCount = nextItems.length;
    },
    setNotice(key, vars) {
      notice = { key, vars };
      renderNotice();
    },
    setZipProgress(done, totalFiles) {
      notice = { key: 'tripo-zipping', vars: { done, total: totalFiles } };
      renderNotice();
    },
    setBusy(next) {
      busy = next;
      renderCounters();
      renderList();
    },
    setPosition(x, y) {
      positioned = true;
      place(x, y);
    },
    applyLocale(next) {
      locale = next;
      applyStaticText();
      renderCounters();
      renderList();
      renderNotice();
    },
    destroy() {
      destroyed = true;

      document.removeEventListener('pointerdown', onDocumentPointerDown, true);
      document.removeEventListener('keydown', onDocumentKeyDown, true);
      window.removeEventListener('resize', onWindowResize);

      root.remove();
    },
  };
}
