/**
 * 几个 provider 共用的小工具：改内联样式、搬属性、换节点。
 *
 * 站点把图标写在 React / Vue 管理的节点里，直接替换节点容易让框架在下一次渲染
 * 时崩溃或叠出两个图标，所以能改样式就只改样式，必须换节点的地方也都保留原件
 * 以便完整回滚。
 */

import type { IconApplication } from '../types';
import { ICON_ATTRIBUTE } from '../types';

/** 改写元素的内联样式，回滚时逐项还原，不碰没动过的样式。 */
export function patchStyles(
  element: HTMLElement,
  styles: Readonly<Record<string, string>>,
): () => void {
  const previous = new Map<string, { value: string; priority: string }>();

  for (const [property, value] of Object.entries(styles)) {
    previous.set(property, {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    });
    element.style.setProperty(property, value);
  }

  return () => {
    for (const [property, saved] of previous) {
      if (saved.value === '') element.style.removeProperty(property);
      else element.style.setProperty(property, saved.value, saved.priority);
    }
  };
}

/** 把原图标的属性搬到新节点上：类名、尺寸、无障碍标签都要跟着走。 */
function copyAttributes(source: HTMLElement, target: HTMLElement): void {
  for (const attribute of source.getAttributeNames()) {
    if (attribute === 'src' || attribute.startsWith(ICON_ATTRIBUTE)) continue;

    target.setAttribute(attribute, source.getAttribute(attribute) ?? '');
  }
}

/**
 * 把图标元素换成 `<img>`。
 *
 * Gitee / Gitea / Forgejo 的图标是字体图标或站点自己的 `<svg>`，改背景图不一定
 * 生效；换节点最稳，代价是原节点被摘下来，回滚时再插回去。
 */
export function replaceWithImage(
  icon: HTMLElement,
  iconUrl: string,
  styles?: Readonly<Record<string, string>>,
): IconApplication {
  const image = document.createElement('img');
  copyAttributes(icon, image);

  image.src = iconUrl;
  image.setAttribute(ICON_ATTRIBUTE, '');
  const restoreStyles = styles === undefined ? null : patchStyles(image, styles);

  icon.replaceWith(image);

  return {
    element: image,
    revert() {
      restoreStyles?.();
      image.removeAttribute(ICON_ATTRIBUTE);
      // 页面可能已经把这行重新渲染过，原节点已经不在树上时不用再插回去。
      if (image.isConnected) image.replaceWith(icon);
    },
  };
}
