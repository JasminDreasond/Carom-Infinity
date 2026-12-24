import { isTauri as isTauriCore, invoke } from '@tauri-apps/api/core';

/**
 * The two questions the client asks about the environment it is running in.
 *
 * They have different answers on purpose: whether this is the desktop window is
 * a runtime question (the same bundle is served to a tab and to Tauri), while
 * whether the build carries the test hooks is decided by `vite.config.ts` and
 * gone from a release.
 *
 * |                 | `vite` (tab) | `vite` (Tauri) | `vite build` |
 * | :-------------- | :----------- | :------------- | :----------- |
 * | `isTauri()`     | `false`      | `true`         | per target   |
 * | `isTestEnvironment()` | `true` | `true`         | `false`      |
 *
 * @module web/utils/environment
 */

/**
 * Whether the client is running inside the desktop window.
 *
 * `@tauri-apps/plugin-http` and the game `User-Agent` are only available
 * there, so this is what the level server transport switches on.
 *
 * @returns `true` for a `tauri dev`/`tauri build` bundle.
 */
export function isTauri(): boolean {
  return isTauriCore();
}

/**
 * Whether this build carries the test hooks (`window.carom`).
 *
 * On for `vite`, off for `vite build`, and `VITE_TEST_API=1` (or `0`) forces
 * it either way.
 *
 * @returns `true` when the hooks should be installed.
 */
export function isTestEnvironment(): boolean {
  return __TEST_API__;
}

/**
 * Closes the desktop window, which ends the application.
 *
 * Does nothing in a tab: a page cannot close a tab it did not open, and the
 * Exit button is not shown there.
 *
 * @returns Resolves once the window was asked to close.
 */
export async function closeWindow(): Promise<void> {
  if (!isTauri()) return;

  const { getCurrentWindow } = await import('@tauri-apps/api/window');

  await getCurrentWindow().close();
}

/**
 * Tells the desktop window it can show itself.
 *
 * The window starts hidden (`visible: false` in `tauri.conf.json`) so the
 * player never sees a frozen frame while `boot` runs `locateDump` and
 * `openGame`.
 */
export async function notifyReady(): Promise<void> {
  if (!isTauri()) return;

  await invoke('app_ready').catch(() => {
    // Showing the window is the last step of the boot; a failure here has
    // nothing left to show and must not replace the game with an error screen.
  });
}
