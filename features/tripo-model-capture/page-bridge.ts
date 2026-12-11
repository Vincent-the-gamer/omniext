/**
 * Tripo model capture: the page-side half.
 *
 * `fetch` and XHR are patched here because a content script's isolated world
 * never sees the page's own requests. Captured blobs stay in this world; the
 * content script only renders the panel and asks for downloads over
 * `postMessage`.
 *
 * Only responses the page already requested are inspected — this script never
 * fetches a model on its own and does not bypass login or download permission.
 */

import {
  PAGE_SOURCE,
  isHostCommand,
  type CaptureItem,
  type CaptureKind,
  type NoticeReason,
  type PageEvent,
} from './protocol';

/** Hard limits for keeping captured blobs in tab memory. */
const MAX_FILE_BYTES = 384 * 1024 * 1024;
const MAX_TOTAL_BYTES = 768 * 1024 * 1024;
const MAX_FILES = 120;

/** Enough bytes to identify every format we accept. */
const MAX_SNIFF_BYTES = 4096;

/** Sample size for the content fingerprint used to recognise duplicates. */
const FINGERPRINT_SAMPLE_BYTES = 8192;

/** Object URLs must outlive the browser's download; revoke them later. */
const OBJECT_URL_LIFETIME_MS = 60_000;

const ZIP_CHUNK_BYTES = 2 * 1024 * 1024;
const ZIP_YIELD_BYTES = 16 * 1024 * 1024;

const MODEL_EXTENSIONS: ReadonlySet<string> = new Set([
  'glb',
  'gltf',
  'fbx',
  'obj',
  'stl',
  'usdz',
  'usd',
  'usdc',
  'ply',
  '3mf',
  'zip',
]);

/** Files a model may reference (`.gltf` buffers, KTX2 textures, MTL libraries). */
const RESOURCE_EXTENSIONS: ReadonlySet<string> = new Set(['bin', 'ktx2', 'mtl']);

/** Text formats that can be recovered from an XHR `text` response. */
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  'gltf',
  'obj',
  'stl',
  'ply',
  'fbx',
  'usd',
  'mtl',
]);

/** Query parameters that carry signatures or credentials; stripped for dedupe. */
const AUTH_PARAMS: ReadonlySet<string> = new Set([
  'token',
  'access_token',
  'auth',
  'authorization',
  'signature',
  'sig',
  'expires',
  'policy',
  'key-pair-id',
  'ossaccesskeyid',
  'googleaccessid',
  'se',
  'sp',
  'sv',
]);

const MAGIC_MIME = /(?:^model\/|gltf|fbx|3mf|usdz|zip|octet-stream|x-binary|x-ktx2)/i;
const HTML_OR_XML = /^(?:<!doctype\s+html|<html\b|<\?xml\b)/i;
const JSON_ERROR = /"(?:error|message|code)"\s*:/;
const JSON_ASSET = /"asset"\s*:/;
const KTX_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a] as const;

interface RequestMeta {
  /** Raw request URL; never posted to the content script. */
  url: string;
  mime: string;
  /** Extension from `Content-Disposition` or the URL path. */
  ext: string;
  suggestedName: string;
}

interface DetectedFormat {
  ext: string;
  kind: CaptureKind;
}

interface StoredItem extends CaptureItem {
  /** Dedupe key; different from the public `id`. */
  key: string;
  blob: Blob;
}

type CaptureXhr = XMLHttpRequest & { __omniextTripoUrl?: string };

const utf8 = new TextDecoder('utf-8', { fatal: false });

let started = false;
let generation = 0;
let serial = 0;
let storedBytes = 0;
let zipping = false;

/** Insertion order drives the panel list. */
const items = new Map<string, StoredItem>();

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function post(event: PageEvent): void {
  window.postMessage(event, '*');
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function fileStamp(date = new Date()): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}_${pad2(
    date.getHours(),
  )}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

function sanitize(value: string): string {
  return (
    value
      .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, '_')
      .replace(/^\.+/, '_')
      .slice(0, 100) || 'model'
  );
}

function requestUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;

  if (typeof input === 'object' && input !== null && 'url' in input) {
    const url = (input as { url?: unknown }).url;
    return typeof url === 'string' ? url : '';
  }

  return '';
}

function pathExtension(url: string): string {
  try {
    const path = new URL(url, location.href).pathname;
    return /\.([a-z0-9]{2,6})$/i.exec(path)?.[1]?.toLowerCase() ?? '';
  } catch {
    return '';
  }
}

function extensionOfName(name: string): string {
  return /\.([a-z0-9]{2,6})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
}

function fileNameFromDisposition(value: string | null): string {
  if (value === null || value === '') return '';

  const encoded = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(value);
  const raw = encoded?.[1];
  if (raw !== undefined) {
    try {
      return decodeURIComponent(raw.trim().replace(/^['"]|['"]$/g, ''));
    } catch {
      // ISO-8859-1 filename below is still usable
    }
  }

  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(value);
  return (plain?.[1] ?? plain?.[2] ?? '').trim();
}

function metaFor(url: string, mime: string | null, disposition: string | null): RequestMeta {
  const suggestedName = fileNameFromDisposition(disposition);
  const ext = extensionOfName(suggestedName) || pathExtension(url);

  return { url, mime: mime ?? '', ext, suggestedName };
}

function isCandidate(meta: RequestMeta): boolean {
  return (
    MODEL_EXTENSIONS.has(meta.ext) ||
    RESOURCE_EXTENSIONS.has(meta.ext) ||
    MAGIC_MIME.test(meta.mime)
  );
}

/** Origin + pathname only, so signed query parameters stay out of the UI. */
function safeLabel(url: string): string {
  try {
    const parsed = new URL(url, location.href);
    return (parsed.origin + parsed.pathname).slice(0, 200);
  } catch {
    return '(unknown)';
  }
}

/** Drop signatures and volatile query parameters before comparing URLs. */
function normalizedUrl(url: string): string {
  try {
    const parsed = new URL(url, location.href);
    parsed.hash = '';

    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (AUTH_PARAMS.has(lower) || /^(?:x-amz-|x-oss-|x-goog-)/.test(lower)) {
        parsed.searchParams.delete(key);
      }
    }

    parsed.searchParams.sort();
    return parsed.toString();
  } catch {
    return url;
  }
}

function ascii(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

function hasPrefix(bytes: Uint8Array, prefix: string): boolean {
  return bytes.length >= prefix.length && ascii(bytes.subarray(0, prefix.length)) === prefix;
}

/**
 * Identify the actual format from the first bytes.
 *
 * A bare `application/octet-stream` with no extension is only accepted when a
 * reliable magic number is present, so arbitrary binaries are not captured.
 */
function detectFormat(meta: RequestMeta, bytes: Uint8Array): DetectedFormat | null {
  if (bytes.length === 0) return null;

  const ext = meta.ext;
  const glb = hasPrefix(bytes, 'glTF');
  const fbx = hasPrefix(bytes, 'Kaydara FBX Binary') || hasPrefix(bytes, '; FBX');
  const zip =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    ((bytes[2] === 3 && bytes[3] === 4) ||
      (bytes[2] === 5 && bytes[3] === 6) ||
      (bytes[2] === 7 && bytes[3] === 8));
  const ktx = bytes.length >= KTX_MAGIC.length && KTX_MAGIC.every((value, index) => bytes[index] === value);
  const ply = hasPrefix(bytes, 'ply\n') || hasPrefix(bytes, 'ply\r\n');
  const usdc = hasPrefix(bytes, 'PXR-USDC');

  const text = utf8.decode(bytes).replace(/^\uFEFF/, '').trimStart();
  if (HTML_OR_XML.test(text)) return null;

  if (/^\s*\{/.test(text)) {
    const head = text.slice(0, 512);
    if (JSON_ERROR.test(head) && !JSON_ASSET.test(head)) return null;
  }

  if (glb) return { ext: 'glb', kind: 'model' };
  if (fbx) return { ext: 'fbx', kind: 'model' };
  if (ktx) return { ext: 'ktx2', kind: 'resource' };
  if (ply) return { ext: 'ply', kind: 'model' };
  if (usdc) return { ext: 'usdc', kind: 'model' };

  if (zip) {
    if (ext === 'zip' || ext === 'usdz' || ext === '3mf') return { ext, kind: 'model' };
    if (/zip|usdz|3mf/i.test(meta.mime)) return { ext: 'zip', kind: 'model' };
    // A ZIP magic alone does not prove the payload is a model.
    return null;
  }

  // These formats are binary; a text-looking response is not a complete file.
  if (ext === 'glb' || ext === 'fbx' || ext === 'ktx2' || ext === 'zip' || ext === 'usdz' || ext === '3mf') {
    return null;
  }

  if (ext === 'gltf' && /^\{/.test(text)) return { ext, kind: 'model' };
  if (ext === 'stl' || ext === 'obj' || ext === 'usd' || ext === 'ply' || ext === 'usdc') {
    return { ext, kind: 'model' };
  }
  if (RESOURCE_EXTENSIONS.has(ext)) return { ext, kind: 'resource' };
  if (/model\/gltf\+json/i.test(meta.mime) && /^\{/.test(text)) {
    return { ext: 'gltf', kind: 'model' };
  }

  // No extension and no reliable header: guessing an extension could save a
  // corrupt model, so leave it alone.
  return null;
}

/** A GLB header declares its total size; a mismatch means a truncated file. */
function glbSizeMatches(blob: Blob, head: Uint8Array): boolean {
  if (head.length < 12 || !hasPrefix(head, 'glTF')) return false;

  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return view.getUint32(8, true) === blob.size;
}

/**
 * Sample the head, middle and tail of a blob.
 *
 * The URL is part of the dedupe key too, so two versions served from the same
 * path are still kept apart by their content.
 */
async function contentFingerprint(blob: Blob): Promise<string> {
  const offsets = new Set([
    0,
    Math.max(0, Math.floor(blob.size / 2) - 4096),
    Math.max(0, blob.size - FINGERPRINT_SAMPLE_BYTES),
  ]);

  let hash = 2166136261;
  for (const offset of offsets) {
    const bytes = new Uint8Array(
      await blob.slice(offset, offset + FINGERPRINT_SAMPLE_BYTES).arrayBuffer(),
    );
    for (const value of bytes) hash = Math.imul(hash ^ value, 16777619);
  }

  return (hash >>> 0).toString(36);
}

function captureName(meta: RequestMeta, format: DetectedFormat, index: number): string {
  let fromPath = '';
  try {
    const path = new URL(meta.url, location.href).pathname;
    fromPath = decodeURIComponent(path.split('/').pop() ?? '');
  } catch {
    // fall back to the generic name below
  }

  let base = sanitize(meta.suggestedName || fromPath || 'model');
  const originalExtension = extensionOfName(base);
  if (originalExtension !== '' && originalExtension !== format.ext) {
    base = base.slice(0, -originalExtension.length - 1);
  }

  if (!base.toLowerCase().endsWith(`.${format.ext}`)) base += `.${format.ext}`;

  return `${fileStamp()}_${pad2(index)}_${base}`;
}

function publicItem(item: StoredItem): CaptureItem {
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    kind: item.kind,
    time: item.time,
    label: item.label,
  };
}

function postState(): void {
  post({
    source: PAGE_SOURCE,
    type: 'state',
    items: Array.from(items.values(), publicItem),
    bytes: storedBytes,
    limits: { file: MAX_FILE_BYTES, total: MAX_TOTAL_BYTES, files: MAX_FILES },
  });
}

function notify(reason: NoticeReason, detail = ''): void {
  post({ source: PAGE_SOURCE, type: 'notice', reason, detail });
}

function clearItems(): void {
  items.clear();
  storedBytes = 0;
  // Anything still reading a response from the old session is now stale.
  generation += 1;
}

async function acceptCapture(
  meta: RequestMeta,
  blob: Blob,
  head: Uint8Array,
  format: DetectedFormat | null,
  token: number,
): Promise<void> {
  if (!started || token !== generation || format === null) return;
  if (blob.size === 0 || blob.size > MAX_FILE_BYTES) return;

  if (format.ext === 'glb' && !glbSizeMatches(blob, head)) {
    notify('glb-truncated', safeLabel(meta.url));
    return;
  }

  const fingerprint = await contentFingerprint(blob);
  if (!started || token !== generation) return;

  const key = `${normalizedUrl(meta.url)}|${blob.size}|${fingerprint}`;
  if (items.has(key)) return;

  if (items.size >= MAX_FILES || storedBytes + blob.size > MAX_TOTAL_BYTES) {
    notify('capacity');
    return;
  }

  serial += 1;
  const item: StoredItem = {
    key,
    id: `tripo-${serial}`,
    url: meta.url,
    name: captureName(meta, format, serial),
    size: blob.size,
    kind: format.kind,
    time: Date.now(),
    label: safeLabel(meta.url),
    blob,
  };

  items.set(key, item);
  storedBytes += blob.size;
  postState();
}

function appendHead(head: Uint8Array, chunk: Uint8Array): Uint8Array {
  if (head.length >= MAX_SNIFF_BYTES) return head;

  const take = Math.min(chunk.length, MAX_SNIFF_BYTES - head.length);
  const merged = new Uint8Array(head.length + take);
  merged.set(head);
  merged.set(chunk.subarray(0, take), head.length);
  return merged;
}

async function inspectBlob(meta: RequestMeta, blob: Blob, token: number): Promise<void> {
  if (!started || token !== generation) return;
  if (blob.size === 0 || blob.size > MAX_FILE_BYTES) return;

  const head = new Uint8Array(await blob.slice(0, MAX_SNIFF_BYTES).arrayBuffer());
  await acceptCapture(meta, blob, head, detectFormat(meta, head), token);
}

async function inspectFetchResponse(
  response: Response,
  meta: RequestMeta,
  token: number,
): Promise<void> {
  // Reading a clone does not consume the page's own response, but it does keep
  // another copy of the body in memory — hence the size limits and head sniff.
  if (response.body === null) {
    await inspectBlob(meta, await response.blob(), token);
    return;
  }

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let received = 0;
  let head = new Uint8Array(0);
  let decided = false;
  let format: DetectedFormat | null = null;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      if (!started || token !== generation) {
        void reader.cancel().catch(() => undefined);
        return;
      }

      received += value.byteLength;
      if (received > MAX_FILE_BYTES) {
        notify('too-large', safeLabel(meta.url));
        void reader.cancel().catch(() => undefined);
        return;
      }

      parts.push(value);
      head = appendHead(head, value);

      if (!decided && head.length >= 512) {
        format = detectFormat(meta, head);
        decided = true;
        if (format === null) {
          void reader.cancel().catch(() => undefined);
          return;
        }
      }
    }

    if (!decided) format = detectFormat(meta, head);
    if (format !== null && received > 0) {
      await acceptCapture(meta, new Blob(parts, { type: meta.mime }), head, format, token);
    }
  } catch (error) {
    notify('read-failed', describe(error));
    try {
      void reader.cancel().catch(() => undefined);
    } catch {
      // already closed
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // already released
    }
  }
}

function captureFetch(url: string, response: Response): void {
  if (!started) return;
  if (response.status !== 200 || response.type === 'opaque') return;

  const meta = metaFor(
    url || response.url,
    response.headers.get('content-type'),
    response.headers.get('content-disposition'),
  );
  if (!isCandidate(meta)) return;

  const length = Number(response.headers.get('content-length') ?? 0);
  if (length > MAX_FILE_BYTES) return;

  const token = generation;
  let clone: Response;
  try {
    clone = response.clone();
  } catch {
    return;
  }

  void inspectFetchResponse(clone, meta, token).catch((error: unknown) => {
    notify('read-failed', describe(error));
  });
}

function captureXhr(xhr: CaptureXhr, token: number): void {
  if (!started || token !== generation || xhr.status !== 200) return;

  const url = xhr.responseURL || xhr.__omniextTripoUrl || '';
  const meta = metaFor(
    url,
    xhr.getResponseHeader('content-type'),
    xhr.getResponseHeader('content-disposition'),
  );
  if (!isCandidate(meta)) return;

  let blob: Blob | null = null;
  if (xhr.responseType === 'blob' && xhr.response instanceof Blob) {
    blob = xhr.response;
  } else if (xhr.responseType === 'arraybuffer' && xhr.response instanceof ArrayBuffer) {
    blob = new Blob([xhr.response]);
  } else if (
    (xhr.responseType === '' || xhr.responseType === 'text') &&
    TEXT_EXTENSIONS.has(meta.ext)
  ) {
    // Text formats can be saved as-is; binary formats read as text would be
    // corrupted, so they are skipped.
    blob = new Blob([xhr.responseText], { type: meta.mime || 'text/plain' });
  }

  if (blob === null || blob.size === 0 || blob.size > MAX_FILE_BYTES) return;

  void inspectBlob(meta, blob, token).catch((error: unknown) => {
    notify('read-failed', describe(error));
  });
}

function installHooks(): void {
  const nativeFetch = window.fetch;
  const nativeOpen = XMLHttpRequest.prototype.open;
  const nativeSend = XMLHttpRequest.prototype.send;

  window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = requestUrl(input);

    return nativeFetch.call(window, input, init).then((response) => {
      try {
        captureFetch(url, response);
      } catch (error) {
        console.warn('[omniext] Tripo capture failed:', error);
      }

      return response;
    });
  };

  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    (this as CaptureXhr).__omniextTripoUrl = requestUrl(url);
    nativeOpen.call(this, method, url, async, username, password);
  };

  XMLHttpRequest.prototype.send = function (
    this: XMLHttpRequest,
    ...args: Parameters<XMLHttpRequest['send']>
  ): void {
    const xhr = this as CaptureXhr;
    const token = generation;
    const onLoadEnd = (): void => {
      try {
        captureXhr(xhr, token);
      } catch (error) {
        console.warn('[omniext] Tripo capture failed:', error);
      }
    };

    xhr.addEventListener('loadend', onLoadEnd, { once: true });

    try {
      nativeSend.call(this, ...args);
    } catch (error) {
      xhr.removeEventListener('loadend', onLoadEnd);
      throw error;
    }
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';

  (document.body ?? document.documentElement).append(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), OBJECT_URL_LIFETIME_MS);
}

function downloadItem(id: string): void {
  for (const item of items.values()) {
    if (item.id !== id) continue;

    try {
      downloadBlob(item.blob, item.name);
    } catch (error) {
      post({ source: PAGE_SOURCE, type: 'failed', action: 'download', detail: describe(error) });
    }
    return;
  }

  post({ source: PAGE_SOURCE, type: 'failed', action: 'download', detail: 'not-found' });
}

/** ZIP without compression: GLB, ZIP and KTX2 payloads are already compressed. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }

  return table;
})();

async function crc32(blob: Blob): Promise<number> {
  let crc = 0xffffffff;
  let offset = 0;

  while (offset < blob.size) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + ZIP_CHUNK_BYTES).arrayBuffer());
    for (const byte of bytes) {
      crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    }

    offset += bytes.length;
    if (offset > 0 && offset % ZIP_YIELD_BYTES === 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      });
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function zipDateTime(time: Date): { date: number; time: number } {
  const year = Math.min(2107, Math.max(1980, time.getFullYear()));

  return {
    date: ((year - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate(),
    time: (time.getHours() << 11) | (time.getMinutes() << 5) | (time.getSeconds() >> 1),
  };
}

async function createZip(
  captures: readonly StoredItem[],
  onProgress: (done: number, total: number) => void,
): Promise<Blob> {
  if (captures.length > 65535) throw new Error('too many files for ZIP32');

  const encoder = new TextEncoder();
  const output: BlobPart[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  let directorySize = 0;

  for (let index = 0; index < captures.length; index += 1) {
    const item = captures[index];
    if (item === undefined) continue;

    const name = encoder.encode(item.name);
    if (name.length > 65535) throw new Error('file name too long');

    const crc = await crc32(item.blob);
    const stamp = zipDateTime(new Date(item.time));

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, stamp.time, true);
    localView.setUint16(12, stamp.date, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, item.size, true);
    localView.setUint32(22, item.size, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, stamp.time, true);
    centralView.setUint16(14, stamp.date, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, item.size, true);
    centralView.setUint32(24, item.size, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);

    output.push(local, item.blob);
    directory.push(central);
    directorySize += central.length;
    offset += local.length + item.size;

    if (offset + directorySize >= 0xffffffff) throw new Error('ZIP32 cannot exceed 4 GiB');
    onProgress(index + 1, captures.length);
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, captures.length, true);
  endView.setUint16(10, captures.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);

  return new Blob([...output, ...directory, end], { type: 'application/zip' });
}

async function runZip(): Promise<void> {
  if (zipping || items.size === 0) return;

  zipping = true;
  try {
    const captures = Array.from(items.values());
    const zip = await createZip(captures, (done, total) => {
      post({ source: PAGE_SOURCE, type: 'zip-progress', done, total });
    });

    downloadBlob(zip, `tripo_models_${fileStamp()}.zip`);
    post({ source: PAGE_SOURCE, type: 'zip-done', count: captures.length });
  } catch (error) {
    post({ source: PAGE_SOURCE, type: 'failed', action: 'zip', detail: describe(error) });
  } finally {
    zipping = false;
  }
}

type BridgeWindow = Window & { __omniextTripoBridge?: boolean };

/**
 * Install the hooks and command listener.
 *
 * Called from the MAIN-world content script at `document_start`, so the patch
 * is in place before the page requests anything. Repeated calls are ignored.
 */
export function installPageBridge(): void {
  const page = window as BridgeWindow;
  if (page.__omniextTripoBridge === true) return;
  page.__omniextTripoBridge = true;

  installHooks();

  window.addEventListener('message', (event: MessageEvent) => {
    // Ignore commands posted by iframes or by the page itself.
    if (event.source !== window) return;

    const command = event.data;
    if (!isHostCommand(command)) return;

    switch (command.type) {
      case 'start':
        if (!started) {
          started = true;
          generation += 1;
        }
        // Repeat the state so a late listener can still sync.
        postState();
        break;
      case 'stop':
        started = false;
        generation += 1;
        if (command.clear) clearItems();
        break;
      case 'clear':
        clearItems();
        postState();
        break;
      case 'download':
        downloadItem(command.id);
        break;
      case 'zip':
        void runZip();
        break;
    }
  });
}
