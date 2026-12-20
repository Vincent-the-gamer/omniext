import { md5 } from '../../md5';
import { fail, type ResolvedLink, type ResolveResult } from '../../protocol';
import {
  base64Of,
  fetchJson,
  isRecord,
  readCookie,
  sizeOf,
  textOf,
  vueInstance,
  type UnknownRecord,
} from './shared';

/**
 * 移动云盘（139 / 移动云空间）：个人网盘的下载接口要求按请求体、北京时间与
 * 随机 key 计算签名；分享链接使用另一个表单接口直接换取出链地址。
 *
 * 页面是 Vue 应用，选中项与分享信息从组件实例里读取。
 */

const YUN_DOWNLOAD_URL =
  'https://yun.139.com/orchestration/personalCloud/uploadAndDownload/v1.0/downloadRequest';
const SHARE_DOWNLOAD_URL = 'https://caiyun.139.com/stapi/outlink/content/download';
const SIGN_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';

interface MobileFile {
  contentId: string;
  owner: string;
  path: string;
  name: string;
  size: number;
}

function isSharePage(pathname: string): boolean {
  return /^\/link|shareweb/.test(pathname);
}

function isHomePage(pathname: string): boolean {
  return /^\/w/.test(pathname);
}

function computedList(watchers: UnknownRecord, key: string): UnknownRecord[] {
  const watcher = watchers[key];
  if (!isRecord(watcher) || !Array.isArray(watcher.value)) return [];
  return watcher.value.filter(isRecord);
}

function selectedItems(): UnknownRecord[] {
  const shareVue = vueInstance(document.querySelector('.main_file_list'));
  if (shareVue !== null && Array.isArray(shareVue.selectList)) {
    const items: UnknownRecord[] = [];
    for (const entry of shareVue.selectList) {
      if (isRecord(entry) && isRecord(entry.item)) items.push(entry.item);
    }
    return items;
  }

  const homeVue = vueInstance(document.querySelector('.home-page'));
  if (homeVue === null || !isRecord(homeVue._computedWatchers)) return [];

  const watchers = homeVue._computedWatchers;
  const fileList = computedList(watchers, 'fileList');
  const dirList = computedList(watchers, 'dirList');
  const selectedFiles = Array.isArray(homeVue.selectedFile) ? homeVue.selectedFile : [];
  const selectedDirs = Array.isArray(homeVue.selectedDir) ? homeVue.selectedDir : [];

  const files = fileList.filter((_, index) =>
    selectedFiles.some((value) => Number(value) === index),
  );
  const dirs = dirList.filter((_, index) =>
    selectedDirs.some((value) => Number(value) === index),
  );

  return [...files, ...dirs];
}

function randomKey(length = 16): string {
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);

  let key = '';
  for (let index = 0; index < length; index += 1) {
    const value = values[index] ?? 0;
    key += SIGN_CHARS.charAt(value % SIGN_CHARS.length);
  }
  return key;
}

function beijingTime(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

function mobileSign(body: unknown, time: string, key: string): string {
  const compact = JSON.stringify(body).replace(/\s*/g, '');
  const encoded = encodeURIComponent(compact);
  const sorted = [...encoded].sort().join('');

  const first = md5(base64Of(sorted));
  const second = md5(`${time}:${key}`);
  return md5(`${first}${second}`).toUpperCase();
}

function collectFiles(selected: readonly UnknownRecord[], share: boolean): {
  files: MobileFile[];
  hasFolder: boolean;
} {
  const files: MobileFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    // 网页里文件夹带 dirEtag / caName，普通文件只有 content/co 字段
    if (Boolean(item.dirEtag) || Boolean(item.caName)) {
      hasFolder = true;
      continue;
    }

    const contentId = textOf(item.contentID) || textOf(item.contentId);
    const path = textOf(item.path) || (share ? contentId : '');
    if (share ? path === '' : contentId === '') continue;

    files.push({
      contentId,
      owner: textOf(item.owner),
      path,
      name: textOf(item.contentName) || textOf(item.coName) || textOf(item.name) || contentId,
      size: sizeOf(item.contentSize) || sizeOf(item.coSize) || sizeOf(item.size),
    });
  }

  return { files, hasFolder };
}

export async function resolveMobile(): Promise<ResolveResult> {
  const path = location.pathname;
  const share = isSharePage(path);
  const home = isHomePage(path);
  if (!share && !home) return fail('unsupported');

  const selected = selectedItems();
  if (selected.length === 0) return fail('no-selection');

  const { files, hasFolder } = collectFiles(selected, share);
  if (files.length === 0) {
    return hasFolder ? fail('folders-only') : fail('failed');
  }

  return share ? resolveShare(files) : resolveHome(files);
}

async function resolveHome(files: readonly MobileFile[]): Promise<ResolveResult> {
  const authorization = readCookie('authorization');
  if (authorization === '') return fail('login');

  const links: ResolvedLink[] = [];
  let lastDetail = '';

  for (const file of files) {
    const body = {
      contentID: file.contentId,
      commonAccountInfo: { account: file.owner, accountType: 1 },
      operation: '0',
      inline: '0',
      extInfo: { isReturnCdnDownloadUrl: '1' },
    };
    const time = beijingTime();
    const key = randomKey();
    const sign = mobileSign(body, time, key);

    const response = await fetchJson<UnknownRecord>(YUN_DOWNLOAD_URL, {
      method: 'POST',
      headers: {
        authorization,
        'x-huawei-channelSrc': '10000034',
        'x-inner-ntwk': '2',
        'mcloud-channel': '1000101',
        'mcloud-client': '10701',
        'mcloud-sign': `${time},${key},${sign}`,
        'content-type': 'application/json;charset=UTF-8',
        caller: 'web',
        'CMS-DEVICE': 'default',
        'x-DeviceInfo': '||9|7.12.0|chrome|118.0.0.0||windows 10||zh-CN|||',
        'x-SvcType': '1',
      },
      body: JSON.stringify(body),
    });

    if (response.status === 401 || response.status === 403) return fail('login');

    const data = response.data;
    if (data.success === true && isRecord(data.data)) {
      const url = textOf(data.data.downloadURL);
      if (url !== '') {
        links.push({ name: file.name, size: file.size, url });
        continue;
      }
    }

    lastDetail = textOf(data.message) || textOf(data.code) || `HTTP ${response.status}`;
  }

  if (links.length === 0) return fail('failed', lastDetail);
  return { ok: true, items: links };
}

async function resolveShare(files: readonly MobileFile[]): Promise<ResolveResult> {
  const shareVue = vueInstance(document.querySelector('.main_file_list'));
  const linkId = shareVue === null ? '' : textOf(shareVue.linkID);
  if (linkId === '') return fail('failed');

  const links: ResolvedLink[] = [];
  let lastDetail = '';

  for (const file of files) {
    const body = new URLSearchParams({
      linkId,
      contentIds: file.path,
      catalogIds: '',
    }).toString();

    const response = await fetchJson<UnknownRecord>(SHARE_DOWNLOAD_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (response.status === 401 || response.status === 403) return fail('login');

    const code = Number(response.data.code);
    if (code === 0 && isRecord(response.data.data)) {
      const url = textOf(response.data.data.redrUrl);
      if (url !== '') {
        links.push({ name: file.name, size: file.size, url });
        continue;
      }
    }

    lastDetail =
      textOf(response.data.message) ||
      textOf(response.data.msg) ||
      (Number.isFinite(code) ? `code ${code}` : `HTTP ${response.status}`);
  }

  if (links.length === 0) return fail('failed', lastDetail);
  return { ok: true, items: links };
}
