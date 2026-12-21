/**
 * The keys the browser keeps for itself, and the game wants back.
 *
 * | key | a tab | the desktop window |
 * | :-- | :-- | :-- |
 * | <kbd>F11</kbd> | full screen, through the Fullscreen API | full screen, through the window |
 * | <kbd>F12</kbd> | nothing, the browser owns it | the developer tools |
 *
 * A tab cannot open the developer tools, so <kbd>F12</kbd> is left to the
 * browser there: it is the one of the two that already works.
 *
 * @module web/input/shortcuts
 */

import { invoke } from '@tauri-apps/api/core';

import { isTauri } from '#web/utils/environment.js';

/** A shortcut the client answers to. */
export type Shortcut = 'fullscreen' | 'devtools';

/**
 * Which shortcut a key is, if it is one.
 *
 * @param event The key that was pressed.
 * @returns The shortcut, or `undefined` for every other key.
 */
export function shortcutOf(event: Pick<KeyboardEvent, 'key'>): Shortcut | undefined {
  switch (event.key) {
    case 'F11':
      return 'fullscreen';
    case 'F12':
      return 'devtools';
    default:
      return undefined;
  }
}

/**
 * Puts the game in full screen, or takes it out of it.
 *
 * The desktop window has its own full screen, which covers the task bar and
 * does not have to be left with `Esc`; a tab only has the element one.
 *
 * @returns Resolves once the window changed.
 */
export async function toggleFullscreen(): Promise<void> {
  if (isTauri()) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const window = getCurrentWindow();

    await window.setFullscreen(!(await window.isFullscreen()));

    return;
  }

  if (document.fullscreenElement === null) {
    await document.documentElement.requestFullscreen();
    return;
  }

  await document.exitFullscreen();
}

/**
 * Opens the developer tools of the window, or closes them.
 *
 * @returns Resolves once the window was asked.
 */
export async function toggleDevTools(): Promise<void> {
  // A tab has no such thing to toggle: the browser already gave F12 a meaning.
  if (!isTauri()) return;

  await invoke('plugin:webview|internal_toggle_devtools');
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

    if (shortcut === undefined) return;

    event.preventDefault();

    // A shortcut that fails silently is a bug report that says "it does not
    // work", so the rejection always has somewhere to go.
    void (shortcut === 'fullscreen' ? toggleFullscreen() : toggleDevTools()).catch(onError);
  };

  window.addEventListener('keydown', onKeyDown);

  return () => window.removeEventListener('keydown', onKeyDown);
}
