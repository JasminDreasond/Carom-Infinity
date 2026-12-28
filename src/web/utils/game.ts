/**
 * The game, as the client loads it.
 *
 * One function, so the shell has exactly one place that knows a dump exists.
 *
 * It is deliberately a dynamic import: `#api/` reads the dump through the file
 * system of the platform — `node:fs` on a server, the origin private file
 * system in a tab — and only half of that pair can be in the initial bundle.
 *
 * @module web/utils/game
 */

import type { Game } from '#api/Game.js';

import { readDesktopDump } from '#web/utils/dump.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { loadGameMods } from '#web/utils/mods.js';

/**
 * Opens the game.
 *
 * The desktop window hands the archive over as bytes (Rust is the only one
 * that may read the disk); everywhere else the path is opened by the API,
 * which knows whether it is a folder or an archive.
 *
 * @param path Path of the archive, as `locateDump()` found it.
 * @returns The game, ready to be asked for its model.
 */
export async function openGame(path: string): Promise<Game> {
  logLoad(`game: opening ${path}`);

  const overlay = await loadGameMods();

  if (isTauri()) {
    const [{ Game: GameClass }, { Dump }, { ArchiveSource }] = await Promise.all([
      import('#api/Game.js'),
      import('#api/Dump.js'),
      import('#api/source.js'),
    ]);

    const bytes = await readDesktopDump();
    const source = new ArchiveSource(path, bytes);
    const game = new GameClass(new Dump(overlay.apply(source), overlay));

    logLoad('game: desktop archive opened');

    return game;
  }

  const { load } = await import('#api/index.js');
  const game = await load(path, { overlay });

  logLoad('game: archive opened');

  return game;
}
