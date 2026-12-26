/**
 * The keys the browser keeps for itself, and the game wants back.
 *
 * | key | a tab | the desktop window |
 * | :-- | :-- | :-- |
 * | <kbd>F5</kbd> | reload, while developing | reload, while developing |
 * | <kbd>F11</kbd> | full screen, through the Fullscreen API | full screen, through the window |
 * | <kbd>F12</kbd> | nothing, the browser owns it | the developer tools |
 *
 * A tab cannot open the developer tools, so <kbd>F12</kbd> is left to the
 * browser there: it is the one of the three that already works. <kbd>F5</kbd>
 * is the other way around: a tab already reloads, a webview does not, and a
 * release belongs to the player, so the key is only taken while developing.
 *
 * @module web/input/shortcuts
 */

import { invoke } from '@tauri-apps/api/core';

import { isTauri } from '#web/utils/environment.js';

/** A shortcut the client answers to. */
export type Shortcut = 'reload' | 'fullscreen' | 'devtools';

/** Inputs that are allowed to keep their native browser shortcuts. */
const SPECIAL_INPUT_SELECTOR = [
  'input:not([type="button"]):not([type="submit"]):not([type="reset"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
].join(',');

/**
 * Whether the event target is a field where the browser shortcuts should work.
 *
 * @param target Event target to inspect.
 * @returns `true` for text/number/range inputs and other editable controls.
 */
export function isSpecialInput(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;

  return target.closest(SPECIAL_INPUT_SELECTOR) !== null;
}

/**
 * Whether a key event is a browser shortcut that must not reach the webview.
 *
 * @param event Keyboard event to inspect.
 * @returns `true` when the browser default should be prevented.
 */
export function isBlockedBrowserShortcut(
  event: KeyboardEvent,
  dev: boolean = import.meta.env.DEV,
): boolean {
  if (event.isComposing) return false;
  if (event.key === 'F11' || event.key === 'F12') return false;
  // F5 is only a development convenience. In a release it is a browser
  // shortcut like any other and must be blocked.
  if (event.key === 'F5') return !dev;

  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  if (/^F\d{1,2}$/.test(event.key)) return true;

  return event.key === 'Backspace';
}

/**
 * Which shortcut a key is, if it is one.
 *
 * @param event The key that was pressed.
 * @returns The shortcut, or `undefined` for every other key.
 */
export function shortcutOf(event: Pick<KeyboardEvent, 'key'>): Shortcut | undefined {
  switch (event.key) {
    case 'F5':
      return 'reload';
    case 'F11':
      return 'fullscreen';
    case 'F12':
      return 'devtools';
    default:
      return undefined;
  }
}

/**
 * Whether the client takes the key away from the browser.
 *
 * Everything but the reload is the game talking to itself and is always ours;
 * the reload is the developer's, and a release never takes it.
 *
 * @param shortcut The shortcut to check.
 * @param dev Whether this is the development build.
 * @returns `true` when the client should handle the key.
 */
export function isShortcutEnabled(shortcut: Shortcut, dev: boolean = import.meta.env.DEV): boolean {
  return shortcut !== 'reload' || dev;
}

/**
 * Whether the game is currently in full screen.
 *
 * @returns `true` when the desktop window or the tab is full screen.
 */
export async function isFullscreen(): Promise<boolean> {
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');

    return getCurrentWindow().isFullscreen();
  }

  return document.fullscreenElement !== null;
}

/**
 * Puts the game in full screen or takes it out of it.
 *
 * The desktop window has its own full screen, which covers the task bar and
 * does not have to be left with `Esc`; a tab only has the element one.
 *
 * @param enabled Whether full screen should be on.
 * @returns Resolves once the window changed.
 */
export async function setFullscreen(enabled: boolean): Promise<void> {
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');

    await getCurrentWindow().setFullscreen(enabled);
  } else if (enabled) {
    if (document.fullscreenElement === null) await document.documentElement.requestFullscreen();
  } else if (document.fullscreenElement !== null) {
    await document.exitFullscreen();
  }

  window.dispatchEvent(new Event('carom:fullscreen'));
}

/**
 * Puts the game in full screen, or takes it out of it.
 *
 * @returns Resolves once the window changed.
 */
export async function toggleFullscreen(): Promise<void> {
  await setFullscreen(!(await isFullscreen()));
}

/**
 * Opens the developer tools of the window, or closes them.
 *
 * @returns Resolves once the window was asked.
 */
export async function toggleDevTools(): Promise<void> {
  // A tab has no such thing to toggle: the browser already gave F12 a meaning.
  if (!isTauri()) return;

  await invoke('toggle_devtools');
}

/**
 * Runs a shortcut.
 *
 * @param shortcut The shortcut to run.
 * @returns Resolves once it is done.
 */
async function run(shortcut: Shortcut): Promise<void> {
  switch (shortcut) {
    case 'reload':
      window.location.reload();
      return;
    case 'fullscreen':
      await toggleFullscreen();
      return;
    default:
      await toggleDevTools();
  }
}

/**
 * Installs the shortcuts of the client.
 *
 * @param onError Called when a shortcut fails, which is almost always a
 *   missing permission in `src-tauri/capabilities`.
 * @returns A function that removes them, for a test to clean up.
 */
export function installShortcuts(onError: (error: unknown) => void = () => {}): () => void {
  /**
   * @param {KeyboardEvent} event The key that was pressed.
   * @returns {void}
   */
  const onKeyDown = (event: KeyboardEvent): void => {
    const shortcut = shortcutOf(event);

    if (shortcut === undefined || !isShortcutEnabled(shortcut)) return;

    // A browser tab owns F12: calling preventDefault() here would swallow the
    // key without opening the browser developer tools.
    if (shortcut === 'devtools' && !isTauri()) return;

    event.preventDefault();

    // A shortcut that fails silently is a bug report that says "it does not
    // work", so the rejection always has somewhere to go.
    void run(shortcut).catch(onError);
  };

  const onBrowserShortcut = (event: KeyboardEvent): void => {
    if (!isBlockedBrowserShortcut(event)) return;
    if (isSpecialInput(event.target) || isSpecialInput(document.activeElement)) return;

    event.preventDefault();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keydown', onBrowserShortcut, true);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keydown', onBrowserShortcut, true);
  };
}
