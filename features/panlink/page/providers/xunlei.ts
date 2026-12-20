import { fail, type ResolvedLink, type ResolveResult } from '../../protocol';
import {
  fetchJson,
  isRecord,
  readStorageObject,
  readStorageString,
  sizeOf,
  textOf,
  vueInstance,
  type UnknownRecord,
} from './shared';

/**
 * 迅雷云盘：从文件列表的 Vue 实例里取选中项，读取 localStorage 里的登录凭据、
 * 验证码与设备号，调用文件详情接口的 `web_content_link`。分享页需先转存。
 */

const FILES_URL = 'https://api-pan.xunlei.com/drive/v1/files/';

interface XunleiFile {
  id: string;
  name: string;
  size: number;
}

interface XunleiAuth {
  tokenType: string;
  accessToken: string;
  captchaToken: string;
  deviceId: string;
}

function selectedItems(): UnknownRecord[] {
  const selected: UnknownRecord[] = [];

  for (const node of document.querySelectorAll('.SourceListItem__item--XxpOC')) {
    const vue = vueInstance(node);
    if (vue === null || !isRecord(vue.info)) continue;

    const info = vue.info;
    const id = textOf(info.id);
    if (id === '') continue;

    const chosen = vue.selected;
    if (Array.isArray(chosen) && chosen.some((value) => textOf(value) === id)) {
      selected.push(info);
    }
  }

  return selected;
}

function readAuth(): XunleiAuth | null {
  let credentials: UnknownRecord | null = null;
  let captcha: UnknownRecord | null = null;

  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key === null) continue;

      if (key.startsWith('credentials_')) {
        const value = readStorageObject(key);
        if (value !== null) credentials = value;
      } else if (/^captcha_\w{16}/.test(key)) {
        const value = readStorageObject(key);
        if (value !== null) captcha = value;
      }
    }
  } catch {
    // localStorage 不可用时按未登录处理
  }

  if (credentials === null) return null;

  const accessToken = textOf(credentials.access_token);
  if (accessToken === '') return null;

  const deviceMatch = /(\w{32})/.exec(readStorageString('deviceid'));

  return {
    tokenType: textOf(credentials.token_type) || 'Bearer',
    accessToken,
    captchaToken: captcha === null ? '' : textOf(captcha.token),
    deviceId: deviceMatch?.[1] ?? '',
  };
}

export async function resolveXunlei(): Promise<ResolveResult> {
  const path = location.pathname;
  if (/^\/(s|share)\//.test(path)) return fail('share-unsave');
  if (path !== '/') return fail('unsupported');

  const selected = selectedItems();
  if (selected.length === 0) return fail('no-selection');

  const files: XunleiFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    if (item.kind === 'drive#folder') {
      hasFolder = true;
      continue;
    }

    const id = textOf(item.id);
    if (id === '') continue;

    files.push({
      id,
      name: textOf(item.name) || id,
      size: sizeOf(item.size),
    });
  }

  if (files.length === 0) return hasFolder ? fail('folders-only') : fail('no-selection');

  const auth = readAuth();
  if (auth === null) return fail('login');

  const links: ResolvedLink[] = [];
  let lastDetail = '';

  for (const file of files) {
    const response = await fetchJson<UnknownRecord>(
      `${FILES_URL}${encodeURIComponent(file.id)}`,
      {
        method: 'GET',
        headers: {
          authorization: `${auth.tokenType} ${auth.accessToken}`,
          'content-type': 'application/json',
          'x-captcha-token': auth.captchaToken,
          'x-device-id': auth.deviceId,
        },
      },
    );

    if (response.status === 401 || response.status === 403) return fail('login');

    const url = textOf(response.data.web_content_link);
    if (url !== '') {
      links.push({ name: file.name, size: file.size, url });
      continue;
    }

    lastDetail =
      textOf(response.data.error) ||
      textOf(response.data.message) ||
      `HTTP ${response.status}`;
  }

  if (links.length === 0) return fail('failed', lastDetail);
  return { ok: true, items: links };
}
