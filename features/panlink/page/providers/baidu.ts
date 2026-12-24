import { fail, type ResolvedLink, type ResolveResult, type ResolveTarget } from '../../protocol';
import {
  fetchJson,
  isRecord,
  sizeOf,
  textOf,
  type UnknownRecord,
} from './shared';

/**
 * 百度网盘：读取当前勾选（或指定行）的文件，用页面自身的 Cookie 与新版
 * 下载接口的签名参数拿到 dlink。
 *
 * 新版网页（`/disk/main`）把文件列表放在 Vue 组件里，下载走带
 * `sign1/sign2/sign3/timestamp` 的 `/api/download`；旧版勾选钩子只在
 * `/disk/home` 或页面尚未升级时存在，因此两套入口都保留。
 *
 * 分享页不直接解析：网页端下载分享文件前必须先保存到自己的网盘。
 */

const TEMPLATE_URL = 'https://pan.baidu.com/api/gettemplatevariable';
const DOWNLOAD_URL = 'https://pan.baidu.com/api/download';

/** 新版网页所有接口共用的基础参数与请求头。 */
const BASE_QUERY = {
  clienttype: '0',
  app_id: '250528',
  web: '1',
};
const AJAX_HEADERS = {
  accept: 'application/json, text/plain, */*',
  'x-requested-with': 'XMLHttpRequest',
};

/**
 * 网页里每个请求都带一个唯一的纯数字 dp-logid，避免被缓存命中。
 * 形状与页面保持一致：6 位会话号 + 00 + 8 位用户号 + 4 位递增序号。
 */
let logSequence = 0;

function randomNumber(digits: number): string {
  const min = 10 ** (digits - 1);
  const span = 9 * min;
  return String(Math.floor(Math.random() * span) + min);
}

function logId(): string {
  logSequence = (logSequence + 1) % 10000;
  return `${randomNumber(6)}00${randomNumber(8)}${String(logSequence).padStart(4, '0')}`;
}

/** 百度对失效签名返回 errno 112/113，原始提示是 expired time error。 */
const EXPIRED_ERRNOS = new Set([112, 113]);

function isExpiredError(errno: number, message: string): boolean {
  return EXPIRED_ERRNOS.has(errno) || /expired|过期/i.test(message);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/** 与网页自身的 Base64 实现保持一致（按字符低字节编码）。 */
function base64Sign(text: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  let index = 0;

  while (index < text.length) {
    const a = text.charCodeAt(index++) & 0xff;
    if (index === text.length) {
      out += alphabet.charAt(a >> 2) + alphabet.charAt((a & 3) << 4) + '==';
      break;
    }

    const b = text.charCodeAt(index++) & 0xff;
    if (index === text.length) {
      out +=
        alphabet.charAt(a >> 2) +
        alphabet.charAt(((a & 3) << 4) | (b >> 4)) +
        alphabet.charAt((b & 15) << 2) +
        '=';
      break;
    }

    const c = text.charCodeAt(index++) & 0xff;
    out +=
      alphabet.charAt(a >> 2) +
      alphabet.charAt(((a & 3) << 4) | (b >> 4)) +
      alphabet.charAt(((b & 15) << 2) | (c >> 6)) +
      alphabet.charAt(c & 63);
  }

  return out;
}

interface BaiduFile {
  /** 用于和接口返回的 `fs_id` 比对。 */
  fsId: string;
  /** 请求参数里保留原始类型（通常为数字），与网页自身的请求一致。 */
  rawFsId: string | number;
  name: string;
  size: number;
}

interface BaiduSignature {
  sign: string;
  timestamp: string;
  vip: number;
}

type SignatureOutcome = { signature: BaiduSignature } | { failure: ResolveResult };

function detectPage(): 'home' | 'share' | 'none' {
  const path = location.pathname;
  if (/^\/disk\/(home|main)/.test(path)) return 'home';
  if (/^\/(s|share)\//.test(path)) return 'share';
  return 'none';
}

function rowVue(row: Element): UnknownRecord | null {
  const candidate = (row as unknown as { __vue__?: unknown }).__vue__;
  return isRecord(candidate) ? candidate : null;
}

function rowItem(row: Element): UnknownRecord | null {
  const vue = rowVue(row);
  return vue !== null && isRecord(vue.item) ? vue.item : null;
}

/** 新版列表里被勾选的行；没有 Vue 实例时退回 DOM 上的 `selected` 类。 */
function newUiSelectedItems(): UnknownRecord[] {
  const items: UnknownRecord[] = [];

  for (const row of document.querySelectorAll('tr.nd-table__body-row')) {
    const vue = rowVue(row);
    const checked = vue !== null && vue.checked === true;
    if (!checked && !row.classList.contains('selected')) continue;

    const item = rowItem(row);
    if (item !== null) {
      items.push(item);
      continue;
    }

    const fsId = row.getAttribute('data-id') ?? '';
    if (fsId === '') continue;

    const title = row.querySelector('.nd-list-name__title-text');
    const name = title?.getAttribute('title') ?? title?.textContent?.trim() ?? '';
    items.push({ fs_id: fsId, server_filename: name });
  }

  return items;
}

function legacySelectedItems(): UnknownRecord[] {
  try {
    const root = document.querySelector('.wp-s-core-pan');
    const vue = root === null ? null : (root as unknown as { __vue__?: unknown }).__vue__;
    if (isRecord(vue) && Array.isArray(vue.selectedList)) {
      return vue.selectedList.filter(isRecord);
    }
  } catch {
    // 页面版本变化时继续尝试下一个入口
  }

  try {
    const requireFn = (window as unknown as { require?: unknown }).require;
    if (typeof requireFn === 'function') {
      const context = (requireFn as (id: string) => unknown)('system-core:context/context.js');
      if (isRecord(context) && isRecord(context.instanceForSystem)) {
        const list = context.instanceForSystem.list;
        if (isRecord(list) && typeof list.getSelected === 'function') {
          const selected = (list.getSelected as () => unknown)();
          if (Array.isArray(selected)) return selected.filter(isRecord);
        }
      }
    }
  } catch {
    // 页面没有提供 system-core 模块
  }

  return [];
}

function selectedItems(): UnknownRecord[] {
  const current = newUiSelectedItems();
  return current.length > 0 ? current : legacySelectedItems();
}

function rawIdOf(value: unknown): string | number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = textOf(value);
  return text === '' ? null : text;
}

function collectFiles(selected: readonly UnknownRecord[]): {
  files: BaiduFile[];
  hasFolder: boolean;
} {
  const files: BaiduFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    const isFolder = Number(item.isdir) === 1 || item.isdir === true;
    if (isFolder) {
      hasFolder = true;
      continue;
    }

    const rawFsId = rawIdOf(item.fs_id);
    if (rawFsId === null) continue;

    files.push({
      fsId: String(rawFsId),
      rawFsId,
      name: textOf(item.server_filename) || textOf(item.filename) || String(rawFsId),
      size: sizeOf(item.size),
    });
  }

  return { files, hasFolder };
}

function findRowItem(fsId: string): UnknownRecord | null {
  for (const row of document.querySelectorAll('tr.nd-table__body-row')) {
    if (row.getAttribute('data-id') !== fsId) continue;
    return rowItem(row);
  }
  return null;
}

/** 新版网页把当前账号的会员类型放在 Vuex 里；读不到时按普通用户处理。 */
function readVipType(): number {
  try {
    const candidates = [
      document.querySelector('tr.nd-table__body-row'),
      document.querySelector('#app'),
      document.body,
    ];

    for (const element of candidates) {
      if (element === null) continue;
      const vue = (element as unknown as { __vue__?: unknown }).__vue__;
      if (!isRecord(vue)) continue;

      const root = isRecord(vue.$root) ? vue.$root : vue;
      for (const instance of [vue, root]) {
        if (!isRecord(instance) || !isRecord(instance.$store)) continue;
        const state = instance.$store.state;
        const userInfo = isRecord(state) ? state.userInfo : null;
        const vip = userInfo !== null && isRecord(userInfo) ? Number(userInfo.vipType) : NaN;
        if (Number.isFinite(vip) && vip > 0) return Math.min(2, Math.floor(vip));
      }
    }
  } catch {
    // 忽略页面结构变化
  }

  const scope = window as unknown as UnknownRecord;
  if (isRecord(scope.locals) && isRecord(scope.locals.userInfo)) {
    const identity = Number(scope.locals.userInfo.vip_identity);
    if (Number.isFinite(identity)) {
      const vip = Math.floor(identity / 10);
      if (vip > 0 && vip <= 2) return vip;
    }
  }

  return 0;
}

/**
 * 读取新版下载接口的签名：模板变量给出 sign1/sign2/sign3 与 timestamp，
 * 页面会执行 sign2 返回的函数并对结果做 Base64。这里与网页自身行为保持一致。
 */
async function readSignature(): Promise<SignatureOutcome> {
  const params = new URLSearchParams({
    fields: JSON.stringify(['sign1', 'sign2', 'sign3', 'timestamp']),
    'dp-logid': logId(),
    ...BASE_QUERY,
  });

  const response = await fetchJson<UnknownRecord>(`${TEMPLATE_URL}?${params.toString()}`, {
    method: 'GET',
    headers: AJAX_HEADERS,
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) return { failure: fail('login') };

  const errno = Number(response.data.errno);
  if (errno === -6 || errno === 3 || errno === 4 || errno === -4 || errno === -5) {
    return { failure: fail('login') };
  }
  if (errno !== 0) {
    const detail = Number.isFinite(errno) ? `errno ${errno}` : `HTTP ${response.status}`;
    return { failure: fail('failed', detail) };
  }

  const result = response.data.result;
  if (!isRecord(result)) return { failure: fail('failed') };

  const sign1 = result.sign1;
  const sign2 = textOf(result.sign2);
  const sign3 = result.sign3;
  const timestamp = textOf(result.timestamp);
  if (textOf(sign1) === '' || sign2 === '' || textOf(sign3) === '' || timestamp === '') {
    return { failure: fail('failed') };
  }

  let sign = '';
  try {
    // sign2 是页面接口返回的函数源码，网页自己也用 new Function 还原它。
    const signer = new Function(`return ${sign2}`)();
    if (typeof signer !== 'function') return { failure: fail('failed') };

    const raw: unknown = signer(sign3, sign1);
    sign = base64Sign(typeof raw === 'string' ? raw : String(raw));
  } catch {
    return { failure: fail('failed') };
  }
  if (sign === '') return { failure: fail('failed') };

  return { signature: { sign, timestamp, vip: readVipType() } };
}

interface DownloadOutcome {
  result: ResolveResult;
  /** 百度把签名时间戳失效报成 expired time error；换一份新签名重试可能成功。 */
  expired: boolean;
}

async function requestDownload(
  files: readonly BaiduFile[],
  signature: BaiduSignature,
): Promise<DownloadOutcome> {
  const { sign, timestamp, vip } = signature;
  const params = new URLSearchParams({
    fidlist: JSON.stringify(files.map((file) => file.rawFsId)),
    type: 'dlink',
    vip: String(vip),
    sign,
    timestamp,
    'dp-logid': logId(),
    ...BASE_QUERY,
  });

  const response = await fetchJson<UnknownRecord>(`${DOWNLOAD_URL}?${params.toString()}`, {
    method: 'GET',
    headers: AJAX_HEADERS,
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) {
    return { result: fail('login'), expired: false };
  }

  const data = response.data;
  const errno = Number(data.errno);
  if (errno === -6 || errno === 3 || errno === 4 || errno === -4 || errno === -5) {
    return { result: fail('login'), expired: false };
  }
  if (errno !== 0) {
    const message = textOf(data.show_msg) || textOf(data.errmsg);
    const code = Number.isFinite(errno) ? `errno ${errno}` : `HTTP ${response.status}`;
    const detail = message === '' ? code : `${message} (${code})`;
    return { result: fail('failed', detail), expired: isExpiredError(errno, message) };
  }

  const rawEntries = Array.isArray(data.dlink)
    ? data.dlink
    : Array.isArray(data.list)
      ? data.list
      : [];
  const entries = rawEntries.filter(isRecord);

  const byId = new Map<string, string>();
  let firstUrl = '';
  for (const entry of entries) {
    const url = textOf(entry.dlink);
    if (url === '') continue;
    if (firstUrl === '') firstUrl = url;

    const id = textOf(entry.fs_id);
    if (id !== '') byId.set(id, url);
  }

  const links: ResolvedLink[] = [];
  for (const file of files) {
    const url = byId.get(file.fsId) ?? (files.length === 1 ? firstUrl : '');
    if (url === '') continue;

    links.push({ name: file.name, size: file.size, url });
  }

  if (links.length === 0) return { result: fail('failed'), expired: false };
  return { result: { ok: true, items: links }, expired: false };
}

/** 每次解析都重新取签名；万一百度返回签名过期，稍等后换新签名再试一次。 */
async function downloadFiles(files: readonly BaiduFile[]): Promise<ResolveResult> {
  const maxAttempts = 2;
  const retryDelayMs = 1000;
  let lastFailure: ResolveResult = fail('failed');

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (attempt > 0) await wait(retryDelayMs);

    const outcome = await readSignature();
    if ('failure' in outcome) {
      lastFailure = outcome.failure;
      if (!outcome.failure.ok && outcome.failure.reason === 'login') return outcome.failure;
      continue;
    }

    const download = await requestDownload(files, outcome.signature);
    if (download.result.ok || !download.expired) return download.result;
    lastFailure = download.result;
  }

  return lastFailure;
}

export async function resolveBaidu(): Promise<ResolveResult> {
  const page = detectPage();
  if (page === 'share') return fail('share-unsave');
  if (page !== 'home') return fail('unsupported');

  const selected = selectedItems();
  if (selected.length === 0) return fail('no-selection');

  const { files, hasFolder } = collectFiles(selected);
  if (files.length === 0) return hasFolder ? fail('folders-only') : fail('no-selection');

  return downloadFiles(files);
}

/** 解析列表行上按钮指定的那一个文件。 */
export async function resolveBaiduTarget(target: ResolveTarget): Promise<ResolveResult> {
  const page = detectPage();
  if (page === 'share') return fail('share-unsave');
  if (page !== 'home') return fail('unsupported');
  if (target.id === '') return fail('no-selection');

  const item = findRowItem(target.id);
  if (item !== null) {
    const isFolder = Number(item.isdir) === 1 || item.isdir === true;
    if (isFolder) return fail('folders-only');
  }

  const rawFsId = item === null ? target.id : (rawIdOf(item.fs_id) ?? target.id);
  const file: BaiduFile = {
    fsId: String(rawFsId),
    rawFsId,
    name:
      (item === null ? '' : textOf(item.server_filename) || textOf(item.filename)) ||
      target.name ||
      String(rawFsId),
    size: item === null ? 0 : sizeOf(item.size),
  };

  return downloadFiles([file]);
}
