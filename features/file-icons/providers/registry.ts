/**
 * provider 清单与站点识别。
 *
 * 固定域名的站点直接按域名命中；自建 GitLab / Gitea / Forgejo 没有固定域名，
 * 只能等 DOM 出来以后按各自的标记探测。探测顺序有讲究：Forgejo 是 Gitea 的
 * 分支，先试 Forgejo，才不会把 Forgejo 的页面交给 Gitea 的选择器。
 */

import type { FileIconProvider } from '../types';
import forgejo from './forgejo';
import gitea from './gitea';
import gitee from './gitee';
import github from './github';
import gitlab from './gitlab';

const providers: readonly FileIconProvider[] = [github, gitlab, gitee, gitea, forgejo];

/** 需要 DOM 探测的自建型 provider，按优先级排列。 */
const DETECT_ORDER = ['forgejo', 'gitea', 'gitlab'] as const;

/** 按域名命中站点；没有固定域名的自建实例返回 null。 */
export function providerForHostname(hostname: string): FileIconProvider | null {
  return providers.find((provider) => provider.hostnames.includes(hostname)) ?? null;
}

/** 按页面标记识别自建实例；都不命中时返回 null。 */
export function providerByDetect(root: ParentNode): FileIconProvider | null {
  for (const id of DETECT_ORDER) {
    const provider = providers.find((item) => item.id === id);
    if (provider?.detect != null && root.querySelector(provider.detect) !== null) {
      return provider;
    }
  }

  return null;
}
