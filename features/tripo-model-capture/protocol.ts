/**
 * Tripo model capture: messages between the content script and the page script.
 *
 * The `fetch` / XHR hooks must live in the page's own JavaScript world — a
 * content script runs in an isolated world, so patching `window.fetch` there
 * would never see the page's requests. The page script keeps the captured blobs
 * and performs the downloads; the content script only renders the panel.
 *
 * Every message carries a `source` field so both sides ignore unrelated
 * `postMessage` traffic on the page.
 */

/** Messages sent by the page script. */
export const PAGE_SOURCE = 'omniext:tripo-page';

/** Messages sent by the content script. */
export const HOST_SOURCE = 'omniext:tripo-host';

/** A model file, or a resource the model depends on (`.bin`, `.ktx2`, `.mtl`). */
export type CaptureKind = 'model' | 'resource';

/** Metadata for one captured file; the blob itself stays in the page script. */
export interface CaptureItem {
  /** Stable id, used to ask the page script for this file. */
  id: string;
  /** Filename the download is saved as. */
  name: string;
  /** Size in bytes. */
  size: number;
  kind: CaptureKind;
  /** Capture time in milliseconds since the epoch. */
  time: number;
  /** Origin + pathname; signed query strings never leave the page. */
  label: string;
}

/** Capture limits, shown in the panel when storage runs out. */
export interface CaptureLimits {
  /** Maximum size of one file. */
  file: number;
  /** Maximum total size kept by this tab. */
  total: number;
  /** Maximum number of files. */
  files: number;
}

/** Why the page script skipped or could not read something. */
export type NoticeReason = 'capacity' | 'too-large' | 'glb-truncated' | 'read-failed';

/** Events posted by the page script. */
export type PageEvent =
  | {
      source: typeof PAGE_SOURCE;
      type: 'state';
      items: CaptureItem[];
      bytes: number;
      limits: CaptureLimits;
    }
  | { source: typeof PAGE_SOURCE; type: 'zip-progress'; done: number; total: number }
  | { source: typeof PAGE_SOURCE; type: 'zip-done'; count: number }
  | { source: typeof PAGE_SOURCE; type: 'failed'; action: 'zip' | 'download'; detail: string }
  | { source: typeof PAGE_SOURCE; type: 'notice'; reason: NoticeReason; detail: string };

/** Commands posted by the content script. */
export type HostCommand =
  | { source: typeof HOST_SOURCE; type: 'start' }
  | { source: typeof HOST_SOURCE; type: 'stop'; clear: boolean }
  | { source: typeof HOST_SOURCE; type: 'clear' }
  | { source: typeof HOST_SOURCE; type: 'download'; id: string }
  | { source: typeof HOST_SOURCE; type: 'zip' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isCaptureItem(value: unknown): value is CaptureItem {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.size === 'number' &&
    (value.kind === 'model' || value.kind === 'resource') &&
    typeof value.time === 'number' &&
    typeof value.label === 'string'
  );
}

function isCaptureLimits(value: unknown): value is CaptureLimits {
  if (!isRecord(value)) return false;

  return (
    typeof value.file === 'number' &&
    typeof value.total === 'number' &&
    typeof value.files === 'number'
  );
}

export function isPageEvent(value: unknown): value is PageEvent {
  if (!isRecord(value) || value.source !== PAGE_SOURCE) return false;

  switch (value.type) {
    case 'state':
      return (
        Array.isArray(value.items) &&
        value.items.every(isCaptureItem) &&
        typeof value.bytes === 'number' &&
        isCaptureLimits(value.limits)
      );
    case 'zip-progress':
      return typeof value.done === 'number' && typeof value.total === 'number';
    case 'zip-done':
      return typeof value.count === 'number';
    case 'failed':
      return (
        (value.action === 'zip' || value.action === 'download') &&
        typeof value.detail === 'string'
      );
    case 'notice':
      return (
        (value.reason === 'capacity' ||
          value.reason === 'too-large' ||
          value.reason === 'glb-truncated' ||
          value.reason === 'read-failed') &&
        typeof value.detail === 'string'
      );
    default:
      return false;
  }
}

export function isHostCommand(value: unknown): value is HostCommand {
  if (!isRecord(value) || value.source !== HOST_SOURCE) return false;

  switch (value.type) {
    case 'start':
    case 'clear':
    case 'zip':
      return true;
    case 'stop':
      return typeof value.clear === 'boolean';
    case 'download':
      return typeof value.id === 'string';
    default:
      return false;
  }
}
