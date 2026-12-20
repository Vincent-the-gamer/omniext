/**
 * 网盘直链解析支持的主机与页面判断。
 *
 * 隔离世界的运行实例用它决定是否挂载浮动入口，页面侧桥接用同一张表选择
 * 对应的解析器。新增网盘时在这里加一行，再补一个 provider 即可。
 */

export type PanProviderId = 'baidu' | 'ali' | 'tianyi' | 'xunlei' | 'quark' | 'mobile';

const HOST_PROVIDERS: Readonly<Record<string, PanProviderId>> = {
  'pan.baidu.com': 'baidu',
  'yun.baidu.com': 'baidu',
  'www.aliyundrive.com': 'ali',
  'aliyundrive.com': 'ali',
  'www.alipan.com': 'ali',
  'alipan.com': 'ali',
  'cloud.189.cn': 'tianyi',
  'pan.xunlei.com': 'xunlei',
  'pan.quark.cn': 'quark',
  'yun.139.com': 'mobile',
  'caiyun.139.com': 'mobile',
};

/** 当前主机对应哪个网盘解析器；不支持的站点返回 null。 */
export function providerForHost(hostname: string): PanProviderId | null {
  return HOST_PROVIDERS[hostname.toLowerCase()] ?? null;
}

export function isPanHost(hostname: string): boolean {
  return providerForHost(hostname) !== null;
}

function isSharePath(pathname: string): boolean {
  return /^\/(s|share)\//.test(pathname);
}

/**
 * 当前页面是否属于该网盘的可用视图（个人网盘或分享页）。
 *
 * 只在首页、引导页等位置不挂入口，避免在登录页或活动页上出现无关按钮；
 * 分享页是否允许解析由各 provider 自己判断（有些需要先保存到网盘）。
 */
export function isPanPathSupported(hostname: string, pathname: string): boolean {
  const provider = providerForHost(hostname);
  if (provider === null) return false;

  switch (provider) {
    case 'baidu':
      return /^\/disk\/(home|main)/.test(pathname) || isSharePath(pathname);
    case 'ali':
      return /^\/drive/.test(pathname) || isSharePath(pathname);
    case 'tianyi':
      return /^\/web\/(main|share)/.test(pathname);
    case 'xunlei':
      return pathname === '/' || isSharePath(pathname);
    case 'quark':
      return /^\/list/.test(pathname) || isSharePath(pathname);
    case 'mobile':
      return /^\/w/.test(pathname) || /^\/link|shareweb/.test(pathname);
  }
}
