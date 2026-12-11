import { storage } from '#imports';
import type { FeatureContext, FeatureRuntime } from '@/features/types';
import {
  isValidLocale,
  localeItem,
  readLocale,
  type Locale,
  type Vars,
} from '@/utils/i18n';
import {
  HOST_SOURCE,
  PAGE_SOURCE,
  isPageEvent,
  type HostCommand,
  type NoticeReason,
  type PageEvent,
} from './protocol';
import { ROOT_ELEMENT_ID, createView, type TripoViewHandle } from './view';

/** Where the capsule was left, shared by all Tripo tabs. */
const CAPSULE_POSITION_KEY = 'local:tripo-capsule-position';

/** The bridge is a MAIN-world content script, so a few retries cover the race. */
const START_RETRY_MS = 2000;
const MAX_START_ATTEMPTS = 5;

const NOTICE_KEYS: Readonly<Record<NoticeReason, string>> = {
  capacity: 'tripo-notice-capacity',
  'too-large': 'tripo-notice-too-large',
  'glb-truncated': 'tripo-notice-glb-truncated',
  'read-failed': 'tripo-notice-read-failed',
};

interface CapsulePosition {
  x: number;
  y: number;
}

const capsulePosition = storage.defineItem<CapsulePosition | null>(CAPSULE_POSITION_KEY, {
  fallback: null,
});

function isCapsulePosition(value: unknown): value is CapsulePosition {
  if (typeof value !== 'object' || value === null) return false;

  const record = value as Record<string, unknown>;
  return (
    typeof record.x === 'number' &&
    Number.isFinite(record.x) &&
    typeof record.y === 'number' &&
    Number.isFinite(record.y)
  );
}

/** Pages where the feature may run: the Studio host and the tripo3d.ai domains. */
function isSupportedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();

  return host === 'studio.tripo3d.com' || host === 'tripo3d.ai' || host.endsWith('.tripo3d.ai');
}

export function createTripoCaptureRuntime(context: FeatureContext): FeatureRuntime {
  const supported = isSupportedHost(context.hostname);

  let active = false;
  let locale: Locale = 'en';
  let view: TripoViewHandle | null = null;
  let unwatchLocale: (() => void) | null = null;
  let ensureTimer: number | null = null;

  let itemCount = 0;
  let previousCount = 0;
  let seenState = false;
  let receivedState = false;
  let startAttempts = 0;
  let bridgeFailureShown = false;

  function send(command: HostCommand): void {
    window.postMessage(command, '*');
  }

  function requestStart(): void {
    if (!active || receivedState) return;

    startAttempts += 1;
    if (startAttempts > MAX_START_ATTEMPTS) {
      if (!bridgeFailureShown) {
        bridgeFailureShown = true;
        view?.setNotice('tripo-bridge-failed');
      }
      return;
    }

    send({ source: HOST_SOURCE, type: 'start' });
  }

  function syncState(message: Extract<PageEvent, { type: 'state' }>): void {
    if (view === null) return;

    view.setState(message.items, message.bytes);

    if (seenState && message.items.length > previousCount) {
      const latest = message.items[message.items.length - 1];
      if (latest !== undefined) view.setNotice('tripo-captured', { name: latest.name });
    }

    seenState = true;
    previousCount = message.items.length;
    itemCount = message.items.length;
    receivedState = true;
  }

  function handlePageEvent(message: PageEvent): void {
    if (!active || view === null) return;

    switch (message.type) {
      case 'state':
        syncState(message);
        break;
      case 'zip-progress':
        view.setZipProgress(message.done, message.total);
        break;
      case 'zip-done':
        view.setBusy(false);
        view.setNotice('tripo-zip-done', { count: message.count });
        break;
      case 'failed':
        view.setBusy(false);
        view.setNotice(message.action === 'zip' ? 'tripo-zip-failed' : 'tripo-download-failed');
        break;
      case 'notice': {
        const vars: Vars | undefined =
          message.detail === '' ? undefined : { detail: message.detail };
        view.setNotice(NOTICE_KEYS[message.reason], vars);
        break;
      }
    }
  }

  function onPageEvent(event: MessageEvent): void {
    // Only accept messages posted in this frame by the page-side bridge.
    if (event.source !== window) return;
    if (!isPageEvent(event.data)) return;

    handlePageEvent(event.data);
  }

  function onDownload(id: string): void {
    send({ source: HOST_SOURCE, type: 'download', id });
  }

  function onZip(): void {
    if (view === null || itemCount === 0) return;

    view.setBusy(true);
    view.setZipProgress(0, itemCount);
    send({ source: HOST_SOURCE, type: 'zip' });
  }

  function onClear(): void {
    send({ source: HOST_SOURCE, type: 'clear' });
    view?.setNotice('tripo-cleared');

    itemCount = 0;
    previousCount = 0;
    seenState = true;
  }

  /** Remove a root left behind by an extension reload. */
  function removeStaleRoot(): void {
    for (const node of document.querySelectorAll(`#${ROOT_ELEMENT_ID}`)) node.remove();
  }

  function mountView(): void {
    removeStaleRoot();

    const handle = createView({
      locale,
      onDownload,
      onZip,
      onClear,
      onMove(position) {
        void capsulePosition.setValue(position).catch(() => undefined);
      },
    });

    view = handle;
    (document.body ?? document.documentElement).append(handle.element);

    void capsulePosition
      .getValue()
      .then((value) => {
        if (!active || view !== handle) return;
        if (isCapsulePosition(value)) handle.setPosition(value.x, value.y);
      })
      .catch(() => undefined);
  }

  function tick(): void {
    if (!active || view === null) return;

    // The page can replace <body>; keep the root attached without watching DOM.
    const parent = document.body ?? document.documentElement;
    if (!view.element.isConnected) parent.append(view.element);

    requestStart();
  }

  return {
    activate() {
      if (active) return;
      // Only the top frame owns the panel; iframe players are left to their host.
      if (window.top !== window) return;
      if (!supported) return;

      active = true;
      receivedState = false;
      startAttempts = 0;
      bridgeFailureShown = false;
      seenState = false;
      previousCount = 0;
      itemCount = 0;

      window.addEventListener('message', onPageEvent);
      mountView();
      requestStart();

      ensureTimer = window.setInterval(tick, START_RETRY_MS);

      void readLocale().then((value) => {
        if (!active) return;

        locale = value;
        view?.applyLocale(locale);
      });

      unwatchLocale = localeItem.watch((value) => {
        if (!active || !isValidLocale(value)) return;

        locale = value;
        view?.applyLocale(locale);
      });
    },
    deactivate() {
      if (!active) return;

      // Turning the feature off releases the captured blobs held by the tab.
      send({ source: HOST_SOURCE, type: 'stop', clear: true });
      active = false;

      window.removeEventListener('message', onPageEvent);

      unwatchLocale?.();
      unwatchLocale = null;

      if (ensureTimer !== null) {
        window.clearInterval(ensureTimer);
        ensureTimer = null;
      }

      view?.destroy();
      view = null;

      itemCount = 0;
      previousCount = 0;
      seenState = false;
      receivedState = false;
    },
  };
}
