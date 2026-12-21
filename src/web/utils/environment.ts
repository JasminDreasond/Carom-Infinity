import { isTauri as isTauriCore } from '@tauri-apps/api/core';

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
