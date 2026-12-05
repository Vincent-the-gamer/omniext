/**
 * 仓库文件图标的站点适配接口。
 *
 * 每个代码托管站的文件列表都是自己的一套 DOM：有的可以直接改现有 `<svg>` 的
 * 背景图，有的必须换成 `<img>`；判断「文件夹 / 子模块 / 是否展开」的依据也各不
 * 相同。把这些差异收在 provider 里，运行时只负责「找到一行 → 换掉它的图标」。
 */

/** 我们写在图标元素上的标记，同时用作“这一行已经处理过”的幂等判断。 */
export const ICON_ATTRIBUTE = 'data-oe-file-icon';

/** 一次图标替换的回滚句柄，停用功能时按相反顺序调用。 */
export interface IconApplication {
  /** 被改写或替换出来的图标元素，用来判断它是否还在页面上。 */
  element: HTMLElement;
  /** 还原成站点原来的图标，并清掉 `ICON_ATTRIBUTE`。 */
  revert(): void;
}

/** 一个代码托管站点的文件列表适配。 */
export interface FileIconProvider {
  /** 稳定 ID，只用于排查问题。 */
  id: string;
  /** 有固定域名的站点；自建实例留空，靠 `detect` 认出来。 */
  hostnames: readonly string[];
  /**
   * 命中这个选择器就认为是该站点，用于没有固定域名的自建实例。
   * `null` 表示只能靠域名判断。
   */
  detect: string | null;
  selectors: {
    /** 文件列表的一行：表格行、树节点或卡片。 */
    row: string;
    /** 行内显示文件名的元素。 */
    filename: string;
    /** 行内显示文件类型图标的元素。 */
    icon: string;
  };
  /** 这一行是文件夹吗？ */
  isDirectory(row: HTMLElement, icon: HTMLElement): boolean;
  /** 这一行是子模块吗？ */
  isSubmodule(row: HTMLElement, icon: HTMLElement): boolean;
  /** 这一行是符号链接吗？ */
  isSymlink(row: HTMLElement, icon: HTMLElement): boolean;
  /** 文件夹是否处于展开状态（决定用 folder 还是 folder-open 图标）。 */
  isExpanded(row: HTMLElement, icon: HTMLElement): boolean;
  /** 各站点对文件名的额外清洗（去掉子模块的 commit sha 等）。 */
  transformFileName(row: HTMLElement, fileName: string): string;
  /** 把 Material 图标应用到这个元素上，返回可完整回滚的句柄。 */
  applyIcon(icon: HTMLElement, iconUrl: string): IconApplication;
}
