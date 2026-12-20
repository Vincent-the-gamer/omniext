import { fail, type ResolvedLink, type ResolveResult } from '../../protocol';
import {
  fetchJson,
  findReactProps,
  isRecord,
  postJson,
  readStorageObject,
  selectedKeysOf,
  sizeOf,
  textOf,
  type UnknownRecord,
} from './shared';

/**
 * 阿里云盘 / 推盘：从文件列表组件的 props 里取选中项，用页面 localStorage 里
 * 的登录令牌调用下载地址接口。分享页使用分享令牌与分享下载接口。
 */

const GET_DOWNLOAD_URL = 'https://api.aliyundrive.com/v2/file/get_download_url';
const GET_SHARE_DOWNLOAD_URL =
  'https://api.aliyundrive.com/v2/file/get_share_link_download_url';

interface AliFile {
  fileId: string;
  driveId: string;
  shareId: string;
  name: string;
  size: number;
}

interface AliSelection {
  items: UnknownRecord[];
  keys: string[];
}

function isSharePage(pathname: string): boolean {
  return /^\/(s|share)\//.test(pathname);
}

function isHomePage(pathname: string): boolean {
  return /^\/drive/.test(pathname);
}

function isGridView(): boolean {
  return document.querySelector('[class^="node-list-grid-view--"]') !== null;
}

function selectedItems(): AliSelection | null {
  const root = document.querySelector('[class^="node-list-table-view--"]');
  if (root === null) return null;

  return findReactProps(root, (props) => {
    if (!Array.isArray(props.dataSource) || props.selectedKeys == null) return null;

    return {
      items: props.dataSource.filter(isRecord),
      keys: selectedKeysOf(props.selectedKeys),
    };
  });
}

function readAccessToken(): { tokenType: string; accessToken: string } | null {
  const raw = readStorageObject('token');
  if (raw === null) return null;

  const accessToken = textOf(raw.access_token);
  if (accessToken === '') return null;

  return { tokenType: textOf(raw.token_type) || 'Bearer', accessToken };
}

export async function resolveAli(): Promise<ResolveResult> {
  const share = isSharePage(location.pathname);
  const home = isHomePage(location.pathname);
  if (!share && !home) return fail('unsupported');
  if (isGridView()) return fail('grid-view');

  const selection = selectedItems();
  if (selection === null || selection.items.length === 0) return fail('no-selection');

  const keys = new Set(selection.keys);
  const selected = selection.items.filter((item) => keys.has(textOf(item.fileId)));
  if (selected.length === 0) return fail('no-selection');

  const auth = readAccessToken();
  if (auth === null) return fail('login');

  const shareInfo = share ? readStorageObject('shareToken') : null;
  const shareToken = shareInfo === null ? '' : textOf(shareInfo.share_token);
  const defaultShareId = shareInfo === null ? '' : textOf(shareInfo.share_id);
  if (share && shareToken === '') return fail('login');

  const files: AliFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    const type = textOf(item.type);
    if (type === 'folder' || type === 'dir' || item.isDir === true) {
      hasFolder = true;
      continue;
    }

    const fileId = textOf(item.fileId);
    if (fileId === '') continue;

    files.push({
      fileId,
      driveId: textOf(item.driveId) || textOf(item.drive_id),
      shareId: textOf(item.shareId) || textOf(item.share_id) || defaultShareId,
      name: textOf(item.name) || textOf(item.fileName) || fileId,
      size: sizeOf(item.size),
    });
  }

  if (files.length === 0) return hasFolder ? fail('folders-only') : fail('no-selection');

  const headers: Record<string, string> = {
    authorization: `${auth.tokenType} ${auth.accessToken}`,
    'content-type': 'application/json;charset=utf-8',
    'x-canary': 'client=windows,app=adrive,version=v6.0.0',
  };
  if (share) headers['x-share-token'] = shareToken;

  const links: ResolvedLink[] = [];
  let lastDetail = '';

  for (const file of files) {
    const response = share
      ? await postJson<UnknownRecord>(
          GET_SHARE_DOWNLOAD_URL,
          { expire_sec: 600, file_id: file.fileId, share_id: file.shareId },
          headers,
        )
      : await postJson<UnknownRecord>(
          GET_DOWNLOAD_URL,
          { drive_id: file.driveId, file_id: file.fileId },
          headers,
        );

    if (response.status === 401 || response.status === 403) return fail('login');

    const code = textOf(response.data.code);
    if (code === 'AccessTokenInvalid' || code === 'InvalidParameter.ShareToken') {
      return fail('login');
    }

    const url = share ? textOf(response.data.download_url) : textOf(response.data.url);
    if (url !== '') {
      links.push({ name: file.name, size: file.size, url });
      continue;
    }

    lastDetail = code || textOf(response.data.message) || `HTTP ${response.status}`;
  }

  if (links.length === 0) return fail('failed', lastDetail);
  return { ok: true, items: links };
}
