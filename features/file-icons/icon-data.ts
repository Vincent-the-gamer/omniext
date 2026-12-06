/**
 * 图标查找表的加载。
 *
 * 表以 gzip + base64 的形式内联在内容脚本里（见 scripts/build-material-icons.mjs）：
 * 内容脚本会注入到每个页面，只有确认是仓库站点、并且用户打开了这个功能，才值得
 * 解压一份 400KB 的 JSON。解压后按页面缓存，反复开关功能不会重复解压。
 */

import type { IconMap } from './lookup';
import { ICON_MAP_GZIP_BASE64 } from './material-icons.generated';

let pending: Promise<IconMap | null> | null = null;

/** 加载并缓存查找表；浏览器能力不足或数据损坏时返回 null（功能静默不生效）。 */
export function loadIconMap(): Promise<IconMap | null> {
  pending ??= decompressIconMap();
  return pending;
}

async function decompressIconMap(): Promise<IconMap | null> {
  if (typeof DecompressionStream === 'undefined') {
    console.warn('[Omniext] 仓库文件图标：当前浏览器不支持 DecompressionStream，功能不生效。');
    return null;
  }

  try {
    const bytes = decodeBase64(ICON_MAP_GZIP_BASE64);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text()) as IconMap;
  } catch (error) {
    console.warn('[Omniext] 仓库文件图标：图标查找表解压失败。', error);
    return null;
  }
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}
