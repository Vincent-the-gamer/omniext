/**
 * 各网盘解析器共用的页面侧小工具。
 *
 * 这里只做读取页面状态与发起请求：页面框架内部对象（Vue / React）以及
 * localStorage 的内容都当成未知数据，逐层做类型收窄，避免版本更新时直接抛错。
 */

export type UnknownRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null;
}

/** 把接口或页面里的值转成展示用字符串；对象、数组等返回空字符串。 */
export function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** 把接口或页面里的文件大小转成字节数；无法识别时为 0。 */
export function sizeOf(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** 读取 localStorage 里的对象（JSON）；不是对象或解析失败时返回 null。 */
export function readStorageObject(key: string): UnknownRecord | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null || raw === '') return null;

    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** 读取 localStorage 里的字符串；兼容原样存储与 JSON 字符串两种写法。 */
export function readStorageString(key: string): string {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return '';

    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'string' ? parsed : raw;
  } catch {
    return localStorage.getItem(key) ?? '';
  }
}

export function readCookie(name: string): string {
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const item = part.trim();
    if (item.startsWith(prefix)) return item.slice(prefix.length);
  }
  return '';
}

/** React 的 `selectedKeys` / `selectedRowKeys` 既可能是数组也可能是逗号字符串。 */
export function selectedKeysOf(value: unknown): string[] {
  if (Array.isArray(value)) {
    const keys: string[] = [];
    for (const item of value) {
      const key = textOf(item);
      if (key !== '') keys.push(key);
    }
    return keys;
  }

  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== '');
  }

  return [];
}

/** 页面里的 UTF-8 文本转 Base64（移动云盘签名要用）。 */
export function base64Of(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

interface VueElement extends Element {
  __vue__?: unknown;
  __vueParentComponent?: unknown;
}

/** 取元素上的 Vue 实例；兼容 Vue 2 的 `__vue__` 与 Vue 3 的组件代理。 */
export function vueInstance(element: Element | null): UnknownRecord | null {
  if (element === null) return null;

  const candidate = element as VueElement;
  if (isRecord(candidate.__vue__)) return candidate.__vue__;

  const parent = candidate.__vueParentComponent;
  if (!isRecord(parent)) return null;
  if (isRecord(parent.proxy)) return parent.proxy;
  return parent;
}

const REACT_PROP_FIELDS = ['pendingProps', 'memoizedProps', 'props'] as const;

function propsCandidates(fiber: UnknownRecord): UnknownRecord[] {
  const result: UnknownRecord[] = [];

  for (const candidate of [fiber, fiber.stateNode]) {
    if (!isRecord(candidate)) continue;
    for (const field of REACT_PROP_FIELDS) {
      const props = candidate[field];
      if (isRecord(props)) result.push(props);
    }
  }

  return result;
}

/**
 * 从元素对应的 React fiber 一路向上找满足条件的 props。
 *
 * 阿里云盘与夸克网盘把文件列表和选中项放在组件 props 里，DOM 本身并不包含
 * 完整数据；不同版本的组件层级会变，所以这里按 props 形状匹配而不是数层级。
 */
export function findReactProps<T>(
  start: Element,
  pick: (props: UnknownRecord) => T | null,
): T | null {
  const record = start as unknown as UnknownRecord;
  const fiberKey = Object.keys(record).find(
    (name) => name.startsWith('__reactFiber$') || name.startsWith('__reactInternalInstance$'),
  );
  if (fiberKey === undefined) return null;

  let fiber: unknown = record[fiberKey];
  for (let depth = 0; depth < 200 && isRecord(fiber); depth += 1) {
    for (const props of propsCandidates(fiber)) {
      const picked = pick(props);
      if (picked !== null) return picked;
    }
    fiber = fiber.return;
  }

  return null;
}

export interface JsonResponse<T> {
  status: number;
  /** 跟随重定向后的最终地址（天翼的 sso 接口从 URL 里取令牌）。 */
  url: string;
  data: T;
}

const REQUEST_TIMEOUT_MS = 15_000;

/**
 * 用当前页面的身份发起请求：`credentials: 'include'` 让同站 Cookie 一起带上，
 * 与网页自身的请求保持一致。始终解析 JSON 文本并用 AbortController 限时。
 */
export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<JsonResponse<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      credentials: 'include',
      ...init,
      signal: controller.signal,
    });
    const text = await response.text();

    let data: unknown = null;
    if (text !== '') {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    return { status: response.status, url: response.url, data: (data ?? {}) as T };
  } finally {
    clearTimeout(timer);
  }
}

export function postJson<T>(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<JsonResponse<T>> {
  return fetchJson<T>(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json;charset=utf-8', ...headers },
    body: JSON.stringify(body),
  });
}
