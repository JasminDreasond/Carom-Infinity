/**
 * The game, in memory.
 *
 * `src/data/` models a level; this package loads one. Point it at the `dump/`
 * folder the builder writes or at the `r-dump.dat` archive it packs into, and
 * it gives back the same object graph either way:
 *
 * ```js
 * import { load } from './src/api/index.js';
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
 * @module api
 */

export { Dump, MANIFESTS } from './Dump.js';
export { Game, load } from './Game.js';
export { ArchiveSource, DirectorySource, joinPath, openSource, Source } from './source.js';
export { BRICK, PLAYFIELD, Simulation } from './Simulation.js';
