/**
 * The game, in memory.
 *
 * `src/data/` models a level; this package loads one. Point it at the `dump/`
 * folder the builder writes or at the `r-dump.dat` archive it packs into, and
 * it gives back the same object graph either way:
 *
 * ```js
 * import { load } from '#api/index.js';
 *
 * const game = await load('r-dump.dat');
 *
 * const [key] = await game.packKeys();
 * const pack = await game.pack(key);
 *
 * const simulation = game.play(pack.rounds[0]);
 * simulation.launch();
 * ```
 *
 * The level server is the one thing that is not in the dump, so it is the one
 * thing that reaches the network:
 *
 * ```js
 * import { CatalogService } from '#api/index.js';
 *
 * const catalog = await CatalogService.open('https://<URL>/gateway/catalog.php');
 * ```
 *
 * @module api
 */

export { CatalogService, getDefaultCatalogUrl, setDefaultCatalogUrl } from '#api/Catalog.js';
export { Dump, MANIFESTS } from '#api/Dump.js';
export { Game, load } from '#api/Game.js';
export { Profile } from '#api/Profile.js';
export { SaveGame, SAVE_VERSION } from '#api/SaveGame.js';
export { Levelset, LevelsetCatalogue } from '#data/Levelset.js';
export { ArchiveSource, FolderSource, joinPath, openSource, Source } from '#api/source.js';
export { BRICK, PLAYFIELD, Simulation } from '#api/Simulation.js';
