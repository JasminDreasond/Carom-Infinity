/**
 * Keyboard and gamepad navigation for every menu.
 *
 * The whole UI is built with real buttons, inputs and dialogs, so the menu
 * layer only needs to move focus and activate the focused element. Raw input
 * comes from `gameInput.onRawInput()`, which keeps keyboard and gamepad
 * behaviour in the same place as the rest of the input layer.
 *
 * @module web/input/menu-navigation
 */

import { gameInput } from '#web/input/gamepad.js';

/** Direction of a spatial navigation move. */
type Direction = 'up' | 'down' | 'left' | 'right';

/** Elements that can receive focus while navigating menus. */
const INTERACTIVE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Elements the menu navigation must never focus or activate. */
const IGNORED_SELECTOR = '[data-menu-navigation="ignore"]';

/** Topmost overlays that should trap focus while they are open. */
const MODAL_SELECTOR =
  '.settings, .selectable-menu, .select-kind, .player-name, .dump, .cli, .crash, .play-flow, .catalog__options, .catalog__stats';

/** Keys that scroll or activate while navigating. */
const NAVIGATION_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Enter',
  'Space',
]);

const captureListeners = new Set<(active: boolean) => void>();
let captureMode = false;
let installed = false;
let dispatchingBack = false;
let lastFocused: HTMLElement | undefined;
let navigationTarget: HTMLElement | undefined;

/**
 * Whether the Test Controls panel currently owns the keyboard/gamepad.
 *
 * @returns `true` while the page must not react to navigation inputs.
 */
export function isMenuCaptureActive(): boolean {
  return captureMode;
}

/**
 * Enables or disables Test Controls capture mode.
 *
 * @param active Whether keyboard and gamepad should stop controlling the page.
 * @returns Nothing.
 */
export function setMenuCapture(active: boolean): void {
  if (captureMode === active) return;

  captureMode = active;
  document.documentElement.classList.toggle('menu-capture', active);

  for (const listener of captureListeners) listener(active);
}

/**
 * Subscribes to capture mode changes.
 *
 * @param listener Callback with the new state.
 * @returns Function that removes the listener.
 */
export function onMenuCaptureChange(listener: (active: boolean) => void): () => void {
  captureListeners.add(listener);

  return () => {
    captureListeners.delete(listener);
  };
}

/**
 * Whether an element is visible and can be focused.
 *
 * @param element Element to test.
 * @returns `true` when it has a box and is not hidden.
 */
function isVisible(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
  if (element.closest('[hidden]') !== null) return false;

  const style = window.getComputedStyle(element);

  if (style.display === 'none' || style.visibility === 'hidden') return false;

  const rect = element.getBoundingClientRect();

  return rect.width > 0 && rect.height > 0;
}

/**
 * Whether an element must be activated with Enter/A before receiving focus.
 *
 * @param element Element to test.
 * @returns `true` for text inputs, selects, checkboxes, ranges, etc.
 */
function isDirectInteractionControl(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;

  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName);
}

/**
 * The element that currently owns the navigation cursor.
 *
 * @returns The current target, if any.
 */
function currentTarget(): HTMLElement | undefined {
  if (
    navigationTarget !== undefined &&
    navigationTarget.isConnected &&
    isVisible(navigationTarget) &&
    document.contains(navigationTarget)
  ) {
    return navigationTarget;
  }

  const active = document.activeElement;

  if (active instanceof HTMLElement && focusableElements().includes(active)) return active;

  return document.querySelector<HTMLElement>('.menu-navigation-focus') ?? undefined;
}

/**
 * Moves the visual navigation cursor to a form control without focusing it.
 *
 * @param target Control to highlight.
 * @returns Nothing.
 */
function markNavigationTarget(target: HTMLElement): void {
  const active = document.activeElement;

  if (active instanceof HTMLElement && active !== document.body && active !== target) {
    active.blur();
  }

  if (navigationTarget !== target) navigationTarget?.classList.remove('menu-navigation-focus');

  navigationTarget = target;
  navigationTarget.classList.add('menu-navigation-focus');
}

/**
 * Clears the visual navigation cursor.
 *
 * @returns Nothing.
 */
function clearNavigationTarget(): void {
  navigationTarget?.classList.remove('menu-navigation-focus');
  navigationTarget = undefined;
}

/**
 * Elements reachable from the current screen, topmost modal first.
 *
 * @returns Focusable elements in DOM order.
 */
function focusableElements(): HTMLElement[] {
  const modals = [...document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)].filter(isVisible);
  const root: ParentNode = modals.at(-1) ?? document;

  return [...root.querySelectorAll<HTMLElement>(INTERACTIVE)].filter(
    (element) => isVisible(element) && element.closest(IGNORED_SELECTOR) === null,
  );
}

/**
 * Whether an element is a form control that can be escaped with Escape/Back.
 *
 * @param element Element to test.
 * @returns `true` for inputs, textareas, selects and contenteditable nodes.
 */
function isFormControl(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;

  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName);
}

/**
 * Whether focus is currently inside a text field.
 *
 * @returns `true` when typing should be left alone.
 */
function isTyping(): boolean {
  const active = document.activeElement;

  if (!isFormControl(active)) return false;
  if (active.isContentEditable) return true;
  if (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT') return true;
  if (active instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'file', 'color'].includes(active.type);
  }

  return false;
}

/**
 * Leaves the focused form control and restores the previous navigation target.
 *
 * @returns `true` when a form control was focused.
 */
function escapeFormControl(): boolean {
  const active = document.activeElement;

  if (!isFormControl(active)) return false;

  active.blur();
  clearNavigationTarget();

  if (lastFocused !== undefined && lastFocused.isConnected && isVisible(lastFocused)) {
    lastFocused.focus({ preventScroll: true });
  }

  return true;
}

/**
 * Whether an element is a range input.
 *
 * @param element Element to test.
 * @returns `true` for `<input type="range">`.
 */
function isRangeInput(element: Element | null): element is HTMLInputElement {
  return element instanceof HTMLInputElement && element.type === 'range';
}

/**
 * Changes a range input and notifies the settings screen.
 *
 * @param input Range input to change.
 * @param delta Direction to move.
 * @returns Nothing.
 */
function adjustRange(input: HTMLInputElement, delta: number): void {
  const step = Number(input.step) || 1;
  const min = input.min === '' ? Number.NEGATIVE_INFINITY : Number(input.min);
  const max = input.max === '' ? Number.POSITIVE_INFINITY : Number(input.max);
  const next = Math.min(max, Math.max(min, Number(input.value) + step * delta));

  input.value = String(next);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Finds the nearest scrollable ancestor of an element.
 *
 * @param element Element being navigated to.
 * @returns The scrollable ancestor, when there is one.
 */
function scrollableParent(element: HTMLElement): HTMLElement | undefined {
  let parent = element.parentElement;

  while (parent !== null && parent !== document.body) {
    const style = window.getComputedStyle(parent);
    const overflowY = style.overflowY;

    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      parent.scrollHeight > parent.clientHeight + 1
    ) {
      return parent;
    }

    parent = parent.parentElement;
  }

  return undefined;
}

/**
 * Scrolls the nearest scrollable ancestor just enough to show an element.
 *
 * @param element Element that received focus.
 * @returns Nothing.
 */
function ensureVisible(element: HTMLElement): void {
  const container = scrollableParent(element);

  if (container === undefined) {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }

  const rect = element.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  const padding = 16;

  if (rect.top < box.top + padding) {
    container.scrollBy({ top: rect.top - box.top - padding, behavior: 'smooth' });
  } else if (rect.bottom > box.bottom - padding) {
    container.scrollBy({ top: rect.bottom - box.bottom + padding, behavior: 'smooth' });
  }
}

/**
 * Converts a physical key/button into a direction.
 *
 * @param key Raw input key.
 * @returns The direction, if the key navigates.
 */
function directionOf(key: string): Direction | undefined {
  switch (key) {
    case 'ArrowUp':
    case 'KeyW':
    case 'Button12':
    case 'Axis1-':
      return 'up';
    case 'ArrowDown':
    case 'KeyS':
    case 'Button13':
    case 'Axis1+':
      return 'down';
    case 'ArrowLeft':
    case 'KeyA':
    case 'Button14':
    case 'Axis0-':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
    case 'Button15':
    case 'Axis0+':
      return 'right';
    default:
      return undefined;
  }
}

/**
 * Focuses one navigation target, using the visual cursor for form controls.
 *
 * @param element Element to focus.
 * @returns Nothing.
 */
function focusElement(element: HTMLElement): void {
  if (isDirectInteractionControl(element)) {
    markNavigationTarget(element);
    ensureVisible(element);
    return;
  }

  clearNavigationTarget();
  element.focus({ preventScroll: true });
  ensureVisible(element);
}

/**
 * Finds the closest element in a direction inside a list.
 *
 * @param current Element that owns the focus.
 * @param elements Candidate elements.
 * @param direction Direction to search.
 * @returns The closest candidate, when there is one.
 */
function spatialNeighbor(
  current: HTMLElement,
  elements: readonly HTMLElement[],
  direction: Direction,
): HTMLElement | undefined {
  const origin = current.getBoundingClientRect();
  const originX = origin.left + origin.width / 2;
  const originY = origin.top + origin.height / 2;
  let best: { element: HTMLElement; score: number } | undefined;

  for (const element of elements) {
    if (element === current) continue;

    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const dx = x - originX;
    const dy = y - originY;
    let primary: number;
    let secondary: number;

    switch (direction) {
      case 'up':
        if (dy > -4) continue;
        primary = -dy;
        secondary = Math.abs(dx);
        break;
      case 'down':
        if (dy < 4) continue;
        primary = dy;
        secondary = Math.abs(dx);
        break;
      case 'left':
        if (dx > -4) continue;
        primary = -dx;
        secondary = Math.abs(dy);
        break;
      default:
        if (dx < 4) continue;
        primary = dx;
        secondary = Math.abs(dy);
    }

    const score = primary + secondary * 2;

    if (best === undefined || score < best.score) best = { element, score };
  }

  return best?.element;
}

/**
 * Navigates the Options dialog by region: tabs, active tab content, footer.
 *
 * @param direction Direction to move.
 * @param current Currently focused element.
 * @returns `true` when the key was handled.
 */
function moveSettingsFocus(direction: Direction, current: HTMLElement): boolean {
  const modal = current.closest<HTMLElement>('.settings');

  if (modal === null) return false;

  const tabs = [...modal.querySelectorAll<HTMLElement>('.settings__tabs .settings__tab')].filter(
    isVisible,
  );
  const body = modal.querySelector<HTMLElement>('.settings__body');
  const bodyElements =
    body === null ? [] : focusableElements().filter((element) => body.contains(element));
  const footer = modal.querySelector<HTMLElement>('.settings__footer');
  const footerElements =
    footer === null ? [] : focusableElements().filter((element) => footer.contains(element));
  const activeTab = current.closest<HTMLElement>('.settings__tab');
  const selectedTab = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0];
  const focusTab = (offset: number): void => {
    if (tabs.length === 0) return;

    const index = activeTab === null ? 0 : tabs.indexOf(activeTab);
    const next = tabs[(index + offset + tabs.length) % tabs.length];

    if (next !== undefined) focusElement(next);
  };

  if (activeTab !== null) {
    if (direction === 'left') {
      focusTab(-1);
      return true;
    }
    if (direction === 'right') {
      focusTab(1);
      return true;
    }
    if (direction === 'down') {
      const target = bodyElements[0] ?? footerElements[0];
      if (target !== undefined) focusElement(target);
      return true;
    }
    return true;
  }

  if (body !== null && body.contains(current)) {
    const target = spatialNeighbor(current, bodyElements, direction);

    if (target !== undefined) {
      focusElement(target);
      return true;
    }

    if (direction === 'up' && selectedTab !== undefined) {
      focusElement(selectedTab);
      return true;
    }

    if (direction === 'down' && footerElements[0] !== undefined) {
      focusElement(footerElements[0]);
      return true;
    }

    return true;
  }

  if (footer !== null && footer.contains(current)) {
    if (direction === 'left' || direction === 'right') {
      const index = footerElements.indexOf(current);
      const next = footerElements[index + (direction === 'right' ? 1 : -1)];

      if (next !== undefined) focusElement(next);
      return true;
    }

    if (direction === 'up') {
      const target = bodyElements[bodyElements.length - 1] ?? selectedTab;

      if (target !== undefined) focusElement(target);
      return true;
    }

    return true;
  }

  return false;
}

/**
 * Moves focus to the closest visible element in a direction.
 *
 * @param direction Direction to move.
 * @returns Nothing.
 */
function moveFocus(direction: Direction): void {
  const elements = focusableElements();

  if (elements.length === 0) return;

  const current = currentTarget() ?? null;

  if (current === null) {
    const target =
      direction === 'up' || direction === 'left' ? elements[elements.length - 1] : elements[0];

    if (target !== undefined) focusElement(target);
    return;
  }

  if (moveSettingsFocus(direction, current)) return;

  const target = spatialNeighbor(current, elements, direction);

  if (target === undefined) {
    const container = scrollableParent(current);

    if (container !== undefined && (direction === 'up' || direction === 'down')) {
      container.scrollBy({ top: direction === 'down' ? 96 : -96, behavior: 'smooth' });
    }
    return;
  }

  focusElement(target);
}

/**
 * Activates the focused element.
 *
 * @returns Nothing.
 */
function activateFocused(): void {
  const target = currentTarget();

  if (target === undefined) {
    const first = focusableElements()[0];

    if (first === undefined) return;
    if (isDirectInteractionControl(first)) markNavigationTarget(first);
    else first.focus({ preventScroll: true });
    return;
  }

  if (target.closest(IGNORED_SELECTOR) !== null) return;

  if (target instanceof HTMLInputElement && ['checkbox', 'radio'].includes(target.type)) {
    target.click();
    return;
  }

  if (isDirectInteractionControl(target)) {
    clearNavigationTarget();
    target.focus({ preventScroll: true });
    ensureVisible(target);
    return;
  }

  target.click();
}

/**
 * Asks the topmost dialog to close.
 *
 * @returns Nothing.
 */
function goBack(): void {
  dispatchingBack = true;
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
  );
  dispatchingBack = false;
}

/**
 * Installs the global menu navigation listeners.
 *
 * @returns Function that removes them.
 */
export function installMenuNavigation(): () => void {
  if (installed) return () => {};
  installed = true;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (dispatchingBack || !event.isTrusted) return;

    if (captureMode) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMenuCapture(false);
        return;
      }

      if (NAVIGATION_KEYS.has(event.code) || event.code === 'Space') event.preventDefault();
      return;
    }

    if (event.key === 'Escape' && isFormControl(document.activeElement)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      escapeFormControl();
      return;
    }

    if (isRangeInput(document.activeElement) && event.key.startsWith('Arrow')) {
      event.preventDefault();
      return;
    }

    if (isTyping()) return;
    if (event.key === 'Escape') return;

    if (NAVIGATION_KEYS.has(event.code) || event.key.startsWith('Arrow')) {
      event.preventDefault();
    }
  };

  const onFocusIn = (event: FocusEvent): void => {
    if (!(event.target instanceof HTMLElement)) return;
    if (event.target === document.body) return;

    if (event.target !== navigationTarget) clearNavigationTarget();

    if (!isFormControl(event.target)) {
      lastFocused = event.target;
    }
  };

  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('focusin', onFocusIn);

  const offRaw = gameInput.onRawInput(({ key, phase }) => {
    if (phase !== 'start') return;

    if (captureMode) {
      if (key === 'Escape' || key === 'Button1') setMenuCapture(false);
      return;
    }

    if (key === 'Escape') return;
    if (key === 'Button1') {
      if (!escapeFormControl()) goBack();
      return;
    }

    const active = document.activeElement;

    if (isRangeInput(active)) {
      const rangeDirection = directionOf(key);

      if (rangeDirection === 'left' || rangeDirection === 'down') {
        adjustRange(active, -1);
        return;
      }

      if (rangeDirection === 'right' || rangeDirection === 'up') {
        adjustRange(active, 1);
        return;
      }
    }

    if (isTyping()) return;

    const direction = directionOf(key);

    if (direction !== undefined) {
      moveFocus(direction);
      return;
    }

    if (key === 'Enter' || key === 'Space' || key === 'Button0') activateFocused();
  });

  return () => {
    installed = false;
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('focusin', onFocusIn);
    offRaw();
  };
}
