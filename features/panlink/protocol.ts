/**
 * 网盘直链解析：隔离世界与页面侧脚本之间的消息协议。
 *
 * 选中文件、登录令牌、Cookie 与网盘接口都只在页面自己的环境里可用，所以
 * 解析放在 MAIN world 的页面脚本里做；内容脚本只发指令、收结果并渲染面板。
 * 每条消息都带 `source` 字段，页面上的其它 postMessage 流量不受影响。
 */

/** 页面侧脚本发出的消息。 */
export const PAGE_SOURCE = 'omniext:panlink-page';

/** 内容脚本发出的消息。 */
export const HOST_SOURCE = 'omniext:panlink-host';

/** 解析出来的一条直链。 */
export interface ResolvedLink {
  name: string;
  /** 文件大小（字节）；未知时为 0。 */
  size: number;
  url: string;
}

/** 解析失败的原因码，文案由界面按当前语言翻译。 */
export type FailureReason =
  | 'no-selection'
  | 'folders-only'
  | 'share-unsave'
  | 'grid-view'
  | 'login'
  | 'unsupported'
  | 'timeout'
  | 'failed'
  | 'bridge';

export type ResolveResult =
  | { ok: true; items: ResolvedLink[] }
  | { ok: false; reason: FailureReason; detail?: string };

/** 指定某一个文件解析（列表行上的按钮），而不是读取页面当前勾选。 */
export interface ResolveTarget {
  /** 页面 DOM 上的文件标识；百度网盘新版列表行为 `data-id`（fs_id）。 */
  id: string;
  name: string;
}

export type PageEvent = {
  source: typeof PAGE_SOURCE;
  type: 'result';
  requestId: string;
  result: ResolveResult;
};

export type HostCommand = {
  source: typeof HOST_SOURCE;
  type: 'resolve';
  requestId: string;
  /** 省略时解析页面当前勾选的文件。 */
  target?: ResolveTarget;
};

const FAILURE_REASONS: readonly FailureReason[] = [
  'no-selection',
  'folders-only',
  'share-unsave',
  'grid-view',
  'login',
  'unsupported',
  'timeout',
  'failed',
  'bridge',
];

export function fail(reason: FailureReason, detail = ''): ResolveResult {
  return detail === '' ? { ok: false, reason } : { ok: false, reason, detail };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isResolvedLink(value: unknown): value is ResolvedLink {
  if (!isRecord(value)) return false;

  return (
    typeof value.name === 'string' &&
    typeof value.size === 'number' &&
    Number.isFinite(value.size) &&
    typeof value.url === 'string'
  );
}

function isResolveResult(value: unknown): value is ResolveResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false;

  if (value.ok) {
    return Array.isArray(value.items) && value.items.every(isResolvedLink);
  }

  return (
    typeof value.reason === 'string' &&
    FAILURE_REASONS.includes(value.reason as FailureReason) &&
    (value.detail === undefined || typeof value.detail === 'string')
  );
}

export function isPageEvent(value: unknown): value is PageEvent {
  if (!isRecord(value) || value.source !== PAGE_SOURCE) return false;
  if (value.type !== 'result') return false;

  return typeof value.requestId === 'string' && isResolveResult(value.result);
}

function isResolveTarget(value: unknown): value is ResolveTarget {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.name === 'string';
}

export function isHostCommand(value: unknown): value is HostCommand {
  if (!isRecord(value) || value.source !== HOST_SOURCE) return false;
  if (value.type !== 'resolve') return false;
  if (value.target !== undefined && !isResolveTarget(value.target)) return false;

  return typeof value.requestId === 'string';
}
