/**
 * 仓库文件图标的运行时。
 *
 * 做法是「找行 → 换图标」：用一条文档级 `MutationObserver` 跟踪页面渲染，把新
 * 出现的文件行交给对应站点的 provider 处理，图标元素上打标记做幂等。这样
 * GitHub 展开文件夹换掉 `<svg>`、GitLab 切换展开状态、GitHub 的 Turbo 跳转
 * 都能自动补上图标，又不会和站点自己的渲染打架。
 *
 * 只在命中仓库站点后才加载图标表；非仓库站点最多做两次页面结构探测就放手。
 */

import { browser } from '#imports';
import type { FeatureRuntime } from '@/features/types';
import { loadIconMap } from './icon-data';
import { resolveIconFile, type FolderStyle, type IconMap } from './lookup';
import { providerByDetect, providerForHostname } from './providers/registry';
import { fileIconsSettings, folderStyleFrom } from './settings';
import type { FileIconProvider, IconApplication } from './types';
import { ICON_ATTRIBUTE } from './types';

/** 会改动行内图标或展开状态的属性；样式不在其中，避免自己写样式时触发重扫。 */
const OBSERVED_ATTRIBUTES = ['class', 'id', 'role', 'aria-expanded', 'data-testid'];

/** 自建实例的探测：DOM 就绪时一次，再补一次，之后彻底放手。 */
const DETECT_ATTEMPTS = 2;
const DETECT_DELAY_MS = 1200;

/** 图标句柄上限：超过后剪掉已经离开页面的行，避免长时间浏览越攒越多。 */
const APPLICATIONS_LIMIT = 600;

/** 跨域 iframe 访问 `window.top` 会抛异常，取不到就按“不是顶层框架”处理。 */
function isTopFrame(): boolean {
  try {
    return window.top === window;
  } catch {
    return false;
  }
}

export function createFileIconsRuntime(): FeatureRuntime {
  let active = false;
  let provider: FileIconProvider | null = null;
  let iconMap: IconMap | null = null;
  let folderStyle: FolderStyle = 'specific';

  let observer: MutationObserver | null = null;
  let frame: number | null = null;
  let unwatchSettings: (() => void) | null = null;
  let cancelDetect: (() => void) | null = null;

  /** 本批次待处理的新节点；用一个 Set 去重，避免同一行被反复处理。 */
  const pending = new Set<Element>();
  const applications = new Set<IconApplication>();

  function iconUrl(file: string): string {
    // WXT 把 getURL 的参数收窄成已知的静态路径；图标文件名是运行时查表得到的，
    // 拼在扩展根地址后面更省事。
    return `${browser.runtime.getURL('/')}material-icons/${file}`;
  }

  /** 确认站点后加载图标表、装观察器、扫一遍现有文件行。 */
  async function bootstrap(): Promise<void> {
    const settings = await fileIconsSettings().getValue();
    const map = await loadIconMap();
    if (!active || provider === null) return;

    iconMap = map;
    folderStyle = folderStyleFrom(settings);
    if (iconMap === null) return;

    watchSettings();
    installObserver();
    scanDocument();
  }

  function watchSettings(): void {
    if (unwatchSettings !== null) return;

    unwatchSettings = fileIconsSettings().watch((value) => {
      if (!active) return;

      const next = folderStyleFrom(value);
      if (next === folderStyle) return;

      folderStyle = next;
      repaint();
    });
  }

  function installObserver(): void {
    if (observer !== null) return;

    const root = document.documentElement;
    if (root === null) {
      // 极早期（document_start 且 <html> 还没建好）等 DOM 就绪再来。
      document.addEventListener('DOMContentLoaded', installObserver, { once: true });
      return;
    }

    observer = new MutationObserver(handleMutations);
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: OBSERVED_ATTRIBUTES,
    });
  }

  function handleMutations(records: MutationRecord[]): void {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target instanceof Element) pending.add(record.target);
        continue;
      }

      for (const node of record.addedNodes) {
        // 我们自己换上去的图标也带标记，别把它当成需要处理的新节点。
        if (node instanceof Element && !node.hasAttribute(ICON_ATTRIBUTE)) pending.add(node);
      }
    }

    schedule();
  }

  function schedule(): void {
    if (frame !== null || pending.size === 0) return;
    frame = window.requestAnimationFrame(flush);
  }

  function flush(): void {
    frame = null;

    if (!active || provider === null || iconMap === null) {
      pending.clear();
      return;
    }

    // Issue 列表、设置页这类没有文件列表的页面也会产生大量 mutation：
    // 每批只查一次，确认没有文件行就整批丢掉。
    if (document.querySelector(provider.selectors.row) === null) {
      pending.clear();
      return;
    }

    const elements = Array.from(pending);
    pending.clear();

    for (const element of elements) {
      if (!element.isConnected) continue;

      // 新节点可能是一整行，也可能是行内被站点换掉的图标；都归到最近的一行上处理。
      const row = element.closest(provider.selectors.row);
      if (row !== null) {
        applyRow(row);
        continue;
      }

      if (element.matches(provider.selectors.row)) applyRow(element);
      for (const nested of element.querySelectorAll(provider.selectors.row)) applyRow(nested);
    }
  }

  function scanDocument(): void {
    if (provider === null) return;

    for (const row of document.querySelectorAll(provider.selectors.row)) {
      applyRow(row);
    }
  }

  function applyRow(row: Element): void {
    if (provider === null || iconMap === null || !(row instanceof HTMLElement)) return;

    const icon = row.querySelector<HTMLElement>(provider.selectors.icon);
    // 没有图标元素的行（README 头、空目录提示等）直接跳过；已经换成 Material
    // 图标的行也跳过，站点重新渲染出新图标后没有标记，会被重新处理。
    if (icon === null || icon.hasAttribute(ICON_ATTRIBUTE)) return;

    const nameElement = row.querySelector(provider.selectors.filename);
    const rawName = nameElement?.textContent?.split('/').reverse()[0]?.replace(/\s+/g, ' ').trim();
    if (rawName === undefined || rawName === '') return;

    const name = provider.transformFileName(row, rawName);
    const directory = provider.isDirectory(row, icon);

    const file = resolveIconFile(iconMap, {
      name,
      directory,
      submodule: provider.isSubmodule(row, icon),
      symlink: provider.isSymlink(row, icon),
      expanded: directory && provider.isExpanded(row, icon),
      folderStyle,
    });

    applications.add(provider.applyIcon(icon, iconUrl(file)));
    pruneApplications();
  }

  /** 剪掉已经不在页面上的行（导航、重新渲染后的旧节点）。 */
  function pruneApplications(): void {
    if (applications.size <= APPLICATIONS_LIMIT) return;

    for (const application of applications) {
      if (!application.element.isConnected) applications.delete(application);
    }
  }

  /** 选项变化后按新风格重画：先完整回滚，再扫一遍。 */
  function repaint(): void {
    if (provider === null || iconMap === null) return;

    revertAll();
    scanDocument();
  }

  function revertAll(): void {
    // 后处理的先还原，保证嵌套/覆盖关系不乱。
    for (const application of Array.from(applications).reverse()) {
      application.revert();
    }
    applications.clear();
  }

  /**
   * 自建实例没有固定域名，只能等页面结构出来。
   *
   * GitLab / Gitea / Forgejo 的标记都在页面最外层，DOM 就绪就能判断；补一次是为了
   * 应对内容脚本比页面模板更早注入的情况。两次都不命中就不再观察这个页面。
   */
  function startDetect(): void {
    stopDetect();

    let attempts = 0;
    let timer: number | null = null;

    const finish = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      document.removeEventListener('DOMContentLoaded', attempt);
      cancelDetect = null;
    };

    const attempt = (): void => {
      if (!active || provider !== null) {
        finish();
        return;
      }

      attempts += 1;

      const detected = providerByDetect(document);
      if (detected !== null) {
        provider = detected;
        finish();
        void bootstrap();
        return;
      }

      if (attempts >= DETECT_ATTEMPTS) {
        finish();
        return;
      }

      timer = window.setTimeout(attempt, DETECT_DELAY_MS);
    };

    cancelDetect = finish;

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attempt, { once: true });
    } else {
      attempt();
    }
  }

  function stopDetect(): void {
    cancelDetect?.();
    cancelDetect = null;
  }

  return {
    activate() {
      if (active) return;
      // 仓库文件列表只在顶层文档里；编辑器、预览这类 iframe 不重复处理。
      if (!isTopFrame()) return;

      active = true;

      provider = providerForHostname(location.hostname);
      if (provider !== null) {
        void bootstrap();
        return;
      }

      // 没有固定域名：可能是自建 GitLab / Gitea / Forgejo，等 DOM 认页面结构。
      startDetect();
    },
    deactivate() {
      if (!active) return;
      active = false;

      stopDetect();
      observer?.disconnect();
      observer = null;

      if (frame !== null) {
        window.cancelAnimationFrame(frame);
        frame = null;
      }
      pending.clear();

      unwatchSettings?.();
      unwatchSettings = null;

      revertAll();

      iconMap = null;
      provider = null;
      folderStyle = 'specific';
    },
  };
}
