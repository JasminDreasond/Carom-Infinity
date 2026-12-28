/**
 * Safe mode: boots the game without loading any `.red` mod.
 *
 * The flag is kept outside the game settings on purpose: a broken mod (or a
 * broken settings document) must never be able to lock the player out of the
 * emergency path that disables mods.
 *
 * @module web/utils/safe-mode
 */

/** Key of the safe-mode flag in the browser storage. */
export const SAFE_MODE_KEY = 'carom:safe-mode';

/**
 * Reads the persisted flag, tolerating browsers that block storage.
 *
 * @returns The raw stored value.
 */
function readFlag(): string | undefined {
  try {
    return globalThis.localStorage?.getItem(SAFE_MODE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the client booted in safe mode.
 *
 * @returns `true` when mods must not be loaded.
 */
export function isSafeMode(): boolean {
  try {
    if (new URLSearchParams(globalThis.location?.search ?? '').get('safeMode') === '1') {
      return true;
    }
  } catch {
    // `location` is absent in tests: fall through to the stored flag.
  }

  return readFlag() === '1';
}

/**
 * Enables or disables safe mode.
 *
 * @param enabled New value.
 * @returns Nothing.
 */
export function setSafeMode(enabled: boolean): void {
  try {
    if (enabled) globalThis.localStorage?.setItem(SAFE_MODE_KEY, '1');
    else globalThis.localStorage?.removeItem(SAFE_MODE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the reload below still works
    // for the current session through the query string.
  }
}

/**
 * Enables safe mode and reloads the game so no mod is loaded.
 *
 * @returns Nothing.
 */
export function startSafeMode(): void {
  setSafeMode(true);

  const url = new URL(globalThis.location.href);

  url.searchParams.set('safeMode', '1');
  globalThis.location.replace(url.toString());
}

/**
 * Leaves safe mode and reloads the game.
 *
 * @returns Nothing.
 */
export function exitSafeMode(): void {
  setSafeMode(false);

  const url = new URL(globalThis.location.href);

  url.searchParams.delete('safeMode');
  globalThis.location.replace(url.toString());
}
