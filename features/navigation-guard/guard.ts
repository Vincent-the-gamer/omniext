import { isGuardStateMessage } from './protocol';

/**
 * 页面世界的导航守卫。
 *
 * 必须在 document_start 注入（由后台登记的内容脚本），这样补丁会先于页面
 * 自己的脚本装上。守卫只拦截页面脚本发起的行为：
 * - `location` 修改、`meta refresh`、脚本提交表单等跨文档跳转（Navigation API）
 * - `window.open`
 * - 脚本伪造的链接 / 提交按钮点击（`element.click()` 与不可信 click 事件）
 *
 * 用户真实的链接点击、表单提交以及浏览器前进/后退不受影响。
 */

const GUARD_MARKER = Symbol.for('omniext.navigation-guard');

interface NavigateEventLike extends Event {
  userInitiated?: boolean;
  hashChange?: boolean;
  navigationType?: string;
  destination?: { sameDocument?: boolean };
}

interface NavigationLike {
  addEventListener(type: 'navigate', listener: (event: NavigateEventLike) => void): void;
}

function isNavigationLike(value: unknown): value is NavigationLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'addEventListener') === 'function'
  );
}

function isNavigationElement(element: Element): boolean {
  if (element.matches('a[href], area[href]')) return true;

  const tag = element.tagName;
  if (tag !== 'BUTTON' && tag !== 'INPUT') return false;

  const control = element as HTMLButtonElement | HTMLInputElement;
  if (!control.form) return false;

  const type = (control.getAttribute('type') ?? (tag === 'BUTTON' ? 'submit' : '')).toLowerCase();
  return tag === 'BUTTON' ? type === 'submit' : type === 'submit' || type === 'image';
}

function hasNavigationElement(event: Event): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
  return path.some((node) => node instanceof Element && isNavigationElement(node));
}

function isInsideNavigationElement(element: Element): boolean {
  let node: Element | null = element;
  while (node) {
    if (isNavigationElement(node)) return true;

    if (node.parentElement) {
      node = node.parentElement;
      continue;
    }

    const root = node.getRootNode();
    node = root instanceof ShadowRoot ? root.host : null;
  }
  return false;
}

export function installNavigationGuard(): void {
  if (Reflect.get(window, GUARD_MARKER)) return;

  try {
    Object.defineProperty(window, GUARD_MARKER, {
      value: true,
      configurable: false,
      writable: false,
    });
  } catch {
    return;
  }

  let active = true;

  window.addEventListener('message', (event) => {
    if (event.source !== window || !isGuardStateMessage(event.data)) return;
    active = event.data.active;
  });

  // 脚本修改 location、meta refresh、脚本提交表单，最终都是页面发起的导航。
  // Navigation API 的 navigate 事件能取消它们，同时保留用户真实点击产生的导航。
  const navigation: unknown = Reflect.get(window, 'navigation');
  if (isNavigationLike(navigation)) {
    navigation.addEventListener('navigate', (event) => {
      if (!active || !event.cancelable) return;
      // 真实点击链接 / 提交表单。
      if (event.userInitiated) return;
      // 页内路由（hash、History API 等）不加载新页面。
      if (event.hashChange || event.destination?.sameDocument) return;
      // 浏览器前进/后退（含 history.back()）保持可用。
      if (event.navigationType === 'traverse') return;

      event.preventDefault();
    });
  }

  const originalOpen = window.open;
  const guardedOpen = function (this: Window, ...args: Parameters<typeof window.open>) {
    if (!active) return originalOpen.apply(this, args);
    return null;
  };
  try {
    Object.defineProperty(window, 'open', {
      value: guardedOpen,
      configurable: false,
      writable: false,
    });
  } catch {
    try {
      window.open = guardedOpen as typeof window.open;
    } catch {
      // 页面已经把 window.open 锁死，无法替换。
    }
  }

  // target="_blank" 的链接和表单不会触发 navigate 事件，需要单独拦截脚本伪造的点击。
  window.addEventListener(
    'click',
    (event) => {
      if (!active || event.isTrusted) return;
      if (!hasNavigationElement(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );

  // 页面常用 a.click() 在地点击隐藏链接；未挂到 DOM 上的元素不经过 window 事件。
  const originalClick = HTMLElement.prototype.click;
  const guardedClick = function (this: HTMLElement) {
    if (active && isNavigationElement(this)) return;
    originalClick.call(this);
  };
  try {
    Object.defineProperty(HTMLElement.prototype, 'click', {
      value: guardedClick,
      configurable: false,
      writable: false,
    });
  } catch {
    // 保留原始行为。
  }

  // dispatchEvent 在脱离文档的链接上也能触发浏览器默认的打开 / 跳转行为。
  const originalDispatchEvent = EventTarget.prototype.dispatchEvent;
  const guardedDispatchEvent = function (this: EventTarget, event: Event) {
    if (
      active &&
      event.type === 'click' &&
      !event.isTrusted &&
      this instanceof Element &&
      isInsideNavigationElement(this)
    ) {
      return false;
    }
    return originalDispatchEvent.call(this, event);
  };
  try {
    Object.defineProperty(EventTarget.prototype, 'dispatchEvent', {
      value: guardedDispatchEvent,
      configurable: false,
      writable: false,
    });
  } catch {
    // 保留原始行为。
  }

  // 脚本调用 form.submit() / requestSubmit() 时不会经过点击事件，
  // 且 target="_blank" 的表单同样不触发 navigate 事件。
  const originalSubmit = HTMLFormElement.prototype.submit;
  const guardedSubmit = function (this: HTMLFormElement) {
    if (active) return;
    originalSubmit.call(this);
  };
  try {
    Object.defineProperty(HTMLFormElement.prototype, 'submit', {
      value: guardedSubmit,
      configurable: false,
      writable: false,
    });
  } catch {
    // 保留原始行为。
  }

  const originalRequestSubmit = HTMLFormElement.prototype.requestSubmit;
  const guardedRequestSubmit = function (
    this: HTMLFormElement,
    ...args: Parameters<HTMLFormElement['requestSubmit']>
  ) {
    if (active) return;
    originalRequestSubmit.apply(this, args);
  };
  try {
    Object.defineProperty(HTMLFormElement.prototype, 'requestSubmit', {
      value: guardedRequestSubmit,
      configurable: false,
      writable: false,
    });
  } catch {
    // 保留原始行为。
  }
}
