/**
 * The game, as the client loads it.
 *
 * One function, so the shell has exactly one place that knows a dump exists.
 *
 * It is deliberately a dynamic import: `#api/` reads the dump through the file
 * system of the platform — `node:fs` on a server, the origin private file
 * system in a tab — and only half of that pair can be in the initial bundle.
 *
 * ```ts
 * const game = await openGame();
 *
 * applyCursors(await game.cursors(), { root: game.root });
 * ```
 *
 * @module web/utils/game
 */

import type { Game } from '#api/Game.js';

/**
 * Where the dump is served from.
 *
 * `VITE_DUMP_URL` at build time, `/dump/` otherwise. In a tab it is a folder
 * of the origin private file system: copy the output of `npm run build` there
 * once and the client reads it like any other.
 */
export const DUMP_URL = __DUMP_URL__;

/**
 * Loads the game the page was served with.
 *
 * @param path Root of the dump, a folder or an archive.
 * @returns The game, ready to be asked for its model.
 */
export async function openGame(path: string = DUMP_URL): Promise<Game> {
  const { load } = await import('#api/index.js');

  return load(path);
}
