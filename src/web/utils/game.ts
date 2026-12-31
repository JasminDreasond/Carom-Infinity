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
import { listEnabledMods, loadGameMods } from '#web/utils/mods.js';
import { createModBootScreen } from '#web/ui/mod-boot-screen.js';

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

  if (isTauri()) {
    const [{ Game: GameClass }, { Dump }, { ArchiveSource }] = await Promise.all([
      import('#api/Game.js'),
      import('#api/Dump.js'),
      import('#api/source.js'),
    ]);

    const bytes = await readDesktopDump();
    const game = new GameClass(new Dump(new ArchiveSource(path, bytes)));

    logLoad('game: desktop archive opened');

    return game;
  }

  const { load } = await import('#api/index.js');
  const game = await load(path);

  logLoad('game: archive opened');

  return game;
}

/**
 * Applies the enabled mods to an opened game.
 *
 * Must run after the settings store is loaded: the list of disabled mods
 * lives in `save/settings.json`, so reading it before `settings.load()` would
 * treat every mod as enabled.
 *
 * @param game Game to wrap with the enabled mods.
 * @returns Resolves once the overlay is installed.
 */
export async function applyGameMods(game: Game): Promise<void> {
  const mods = await listEnabledMods();

  if (mods.length === 0) {
    game.dump.setOverlay(await loadGameMods({ mods }));
    return;
  }

  const screen = await createModBootScreen(mods);

  try {
    const overlay = await loadGameMods({
      mods,
      onProgress: (progress) => screen.update(progress),
    });

    game.dump.setOverlay(overlay);
    await screen.done();
  } catch (error) {
    await screen.fail(error);
    throw error;
  }
}
