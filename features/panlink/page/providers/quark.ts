import { fail, type ResolvedLink, type ResolveResult } from '../../protocol';
import {
  fetchJson,
  findReactProps,
  isRecord,
  selectedKeysOf,
  sizeOf,
  textOf,
  type UnknownRecord,
} from './shared';

/**
 * 夸克网盘：从文件列表组件的 React props 里取选中项，请求下载接口。
 * 接口用页面同站的登录 Cookie 鉴权，因此请求要带 `credentials: 'include'`。
 * 分享页需先把文件保存到自己的网盘。
 */

const DOWNLOAD_URL = 'https://drive.quark.cn/1/clouddrive/file/download?pr=ucpro&fr=pc';

interface QuarkFile {
  fid: string;
  name: string;
  size: number;
}

interface QuarkSelection {
  items: UnknownRecord[];
  keys: string[];
}

function selectedItems(): UnknownRecord[] {
  const root = document.getElementsByClassName('file-list')[0];
  if (root === undefined) return [];

  const selection = findReactProps<QuarkSelection>(root, (props) => {
    if (!Array.isArray(props.list) || props.selectedRowKeys == null) return null;

    return {
      items: props.list.filter(isRecord),
      keys: selectedKeysOf(props.selectedRowKeys),
    };
  });
  if (selection === null) return [];

  const keys = new Set(selection.keys);
  return selection.items.filter((item) => keys.has(textOf(item.fid)));
}

export async function resolveQuark(): Promise<ResolveResult> {
  const path = location.pathname;
  if (/^\/(s|share)\//.test(path)) return fail('share-unsave');
  if (!/^\/list/.test(path)) return fail('unsupported');

  const selected = selectedItems();
  if (selected.length === 0) return fail('no-selection');

  const files: QuarkFile[] = [];
  let hasFolder = false;

  for (const item of selected) {
    // 网页里文件夹的 `file` 为 false，文件为 true 或非 false
    if (item.file === false) {
      hasFolder = true;
      continue;
    }

    const fid = textOf(item.fid);
    if (fid === '') continue;

    files.push({
      fid,
      name: textOf(item.file_name) || textOf(item.name) || fid,
      size: sizeOf(item.size),
    });
  }

  if (files.length === 0) return hasFolder ? fail('folders-only') : fail('no-selection');

  // 浏览器不允许脚本覆盖 User-Agent，这里沿用页面自身的 UA 与 Cookie。
  const response = await fetchJson<UnknownRecord>(DOWNLOAD_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json;charset=utf-8' },
    body: JSON.stringify({ fids: files.map((file) => file.fid) }),
  });

  if (response.status === 401 || response.status === 403) return fail('login');

  const code = Number(response.data.code);
  if (code === 31001) return fail('login');
  if (code !== 0) {
    const detail =
      textOf(response.data.message) ||
      (Number.isFinite(code) ? `code ${code}` : `HTTP ${response.status}`);
    return fail('failed', detail);
  }

  const entries = Array.isArray(response.data.data) ? response.data.data.filter(isRecord) : [];
  const byId = new Map(files.map((file) => [file.fid, file] as const));
  const links: ResolvedLink[] = [];

  for (const entry of entries) {
    const url = textOf(entry.download_url);
    if (url === '') continue;

    const fid = textOf(entry.fid);
    const file = fid === '' ? undefined : byId.get(fid);
    links.push({
      name: textOf(entry.file_name) || file?.name || fid || 'file',
      size: sizeOf(entry.size) || file?.size || 0,
      url,
    });
  }

  if (links.length === 0) return fail('failed');
  return { ok: true, items: links };
}
