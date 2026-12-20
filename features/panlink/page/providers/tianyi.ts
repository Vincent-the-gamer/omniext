import { md5 } from '../../md5';
import { fail, type ResolvedLink, type ResolveResult } from '../../protocol';
import {
  fetchJson,
  isRecord,
  readStorageString,
  sizeOf,
  textOf,
  vueInstance,
  type UnknownRecord,
} from './shared';

/**
 * 天翼云盘：从 Vue 组件实例里取选中项，用页面里的 AccessToken 计算
 * MD5 签名后调用开放平台的下载地址接口。个人网盘与分享页共用同一接口，
 * 分享文件会多带 `shareId` 与 `dt=1`。
 */

const SSO_URL = 'https://api.cloud.189.cn/open/oauth2/ssoH5.action';
const DOWNLOAD_URL = 'https://api.cloud.189.cn/open/file/getFileDownloadUrl.action';

interface TianyiFile {
  fileId: string;
  shareId: string;
  name: string;
  size: number;
}

function selectedItems(): UnknownRecord[] {
  const listVue = vueInstance(document.querySelector('.c-file-list'));
  if (listVue !== null && Array.isArray(listVue.selectedList)) {
    return listVue.selectedList.filter(isRecord);
  }

  const detailVue = vueInstance(document.querySelector('.info-detail'));
  if (detailVue !== null && isRecord(detailVue.fileDetail)) {
    return [detailVue.fileDetail];
  }

  return [];
}

function storedToken(): string {
  return readStorageString('accessToken').trim();
}

async function acquireToken(): Promise<string> {
  const existing = storedToken();
  if (existing !== '') return existing;

  try {
    const response = await fetchJson<UnknownRecord>(SSO_URL, { method: 'GET' });
    const match = /accessToken=([^&]+)/.exec(response.url);
    const token = match?.[1] ?? '';
    if (token === '') return '';

    try {
      localStorage.setItem('accessToken', token);
    } catch {
      // 页面禁止写入 localStorage 时只影响下次复用
    }
    return token;
  } catch {
    return '';
  }
}

export async function resolveTianyi(): Promise<ResolveResult> {
  const path = location.pathname;
  if (!/^\/web\/(main|share)/.test(path)) return fail('unsupported');

  const selected = selectedItems();
  if (selected.length === 0) return fail('no-selection');

  const files: TianyiFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    if (item.isFolder === true) {
      hasFolder = true;
      continue;
    }

    const fileId = textOf(item.fileId);
    if (fileId === '') continue;

    files.push({
      fileId,
      shareId: textOf(item.shareId),
      name: textOf(item.fileName) || textOf(item.name) || fileId,
      size: sizeOf(item.size),
    });
  }

  if (files.length === 0) return hasFolder ? fail('folders-only') : fail('no-selection');

  const token = await acquireToken();
  if (token === '') return fail('login');

  const links: ResolvedLink[] = [];
  let lastDetail = '';

  for (const file of files) {
    const timestamp = Date.now();
    let signed = `AccessToken=${token}&Timestamp=${timestamp}&fileId=${file.fileId}`;

    const params = new URLSearchParams({ fileId: file.fileId });
    if (file.shareId !== '') {
      signed = `AccessToken=${token}&Timestamp=${timestamp}&dt=1&fileId=${file.fileId}&shareId=${file.shareId}`;
      params.set('dt', '1');
      params.set('shareId', file.shareId);
    }

    const response = await fetchJson<UnknownRecord>(`${DOWNLOAD_URL}?${params.toString()}`, {
      method: 'GET',
      headers: {
        accept: 'application/json;charset=UTF-8',
        'sign-type': '1',
        accesstoken: token,
        timestamp: String(timestamp),
        signature: md5(signed),
      },
    });

    if (response.status === 401 || response.status === 403) return fail('login');

    const data = response.data;
    const errorCode = textOf(data.errorCode);
    if (errorCode === 'InvalidSessionKey') return fail('login');
    if (textOf(data.res_code) === 'ShareNotFoundFlatDir') return fail('share-unsave');

    if (Number(data.res_code) === 0) {
      const url = textOf(data.fileDownloadUrl);
      if (url !== '') {
        links.push({ name: file.name, size: file.size, url });
        continue;
      }
    }

    lastDetail =
      textOf(data.errorMessage) ||
      errorCode ||
      textOf(data.res_message) ||
      `HTTP ${response.status}`;
  }

  if (links.length === 0) return fail('failed', lastDetail);
  return { ok: true, items: links };
}
