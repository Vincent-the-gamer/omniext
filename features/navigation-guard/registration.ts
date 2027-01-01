import type { FeatureSettings } from '@/utils/feature-settings';

/** 动态注册导航守卫所需的匹配范围。 */
export interface NavigationGuardRegistration {
  matches: string[];
  excludeMatches?: string[];
}

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/**
 * 把规则转成 Chrome match pattern；无法表达（例如 `192.168.1.*` 这种中间通配）
 * 时返回 null，由内容脚本在读取设置后请求后台立即注入。
 */
function ruleToPatterns(rule: string): string[] | null {
  if (rule === '*') return ['<all_urls>'];

  if (rule.startsWith('*.')) {
    const base = rule.slice(2);
    if (base.includes('*') || base.length > 253 || !HOSTNAME.test(base)) return null;
    return [`*://${base}/*`, `*://*.${base}/*`];
  }

  if (rule.includes('*')) return null;

  if (rule.includes(':')) {
    try {
      new URL(`http://[${rule}]/`);
    } catch {
      return null;
    }
    return [`*://[${rule}]/*`];
  }

  if (IPV4.test(rule)) {
    if (!rule.split('.').every((part) => Number(part) <= 255)) return null;
    return [`*://${rule}/*`];
  }

  if (rule.length > 253 || !HOSTNAME.test(rule)) return null;
  return [`*://${rule}/*`, `*://*.${rule}/*`];
}

/**
 * 计算当前设置需要动态注册的页面脚本范围。
 *
 * - `all`：所有页面；
 * - `whitelist`：规则可转成 match pattern 的部分在 document_start 直接注入，
 *   其余规则由内容脚本运行时请后台补注入；
 * - `blacklist`：用 `excludeMatches` 排除规则命中的域名；如果有规则无法写成
 *   match pattern，只能全部改为运行时补注入，避免误伤被排除的站点。
 */
export function planNavigationGuard(settings: FeatureSettings): NavigationGuardRegistration | null {
  if (!settings.enabled) return null;

  if (settings.scope === 'all') {
    return { matches: ['<all_urls>'] };
  }

  const patterns: string[] = [];
  let unrepresentable = false;

  for (const rule of settings.rules) {
    const converted = ruleToPatterns(rule);
    if (converted === null) {
      unrepresentable = true;
      continue;
    }
    patterns.push(...converted);
  }

  const allPages = patterns.includes('<all_urls>');

  if (settings.scope === 'whitelist') {
    if (allPages) return { matches: ['<all_urls>'] };
    const matches = [...new Set(patterns)];
    // 其余（无法转成 match pattern 的）规则交给运行时补注入。
    return matches.length > 0 ? { matches } : null;
  }

  // blacklist
  if (allPages || unrepresentable) return null;

  const excludeMatches = [...new Set(patterns)];
  return excludeMatches.length > 0
    ? { matches: ['<all_urls>'], excludeMatches }
    : { matches: ['<all_urls>'] };
}
