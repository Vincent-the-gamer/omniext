import type { PanProviderId } from '../../hosts';
import { fail, type ResolveResult, type ResolveTarget } from '../../protocol';
import { resolveAli } from './ali';
import { resolveBaidu, resolveBaiduTarget } from './baidu';
import { resolveMobile } from './mobile';
import { resolveQuark } from './quark';
import { resolveTianyi } from './tianyi';
import { resolveXunlei } from './xunlei';

export function resolveForProvider(
  provider: PanProviderId,
  target?: ResolveTarget,
): Promise<ResolveResult> {
  if (target !== undefined) {
    // 目前只有百度网盘新版列表支持行内按钮直接指定文件。
    return provider === 'baidu' ? resolveBaiduTarget(target) : Promise.resolve(fail('unsupported'));
  }

  switch (provider) {
    case 'baidu':
      return resolveBaidu();
    case 'ali':
      return resolveAli();
    case 'tianyi':
      return resolveTianyi();
    case 'xunlei':
      return resolveXunlei();
    case 'quark':
      return resolveQuark();
    case 'mobile':
      return resolveMobile();
  }
}
