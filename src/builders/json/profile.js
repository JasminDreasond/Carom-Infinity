import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger } from '#utils/logger.js';
import { fileExists } from '#builders/utils/fs-utils.js';
import { statsToJson } from '#builders/utils/stats.js';
import { levelsetsToJson } from '#builders/utils/levelsets.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * The parsed save files, keyed by the name of the file they came from.
 *
 * @typedef {object} ProfileManifest
 * @property {Stats} [Stats] Parsed `Stats.dat`.
 * @property {Levelsets} [Levelsets] Parsed `Levelsets.dat`.
 */

/**
 * Reads the player profile and the level set cache.
 *
 * `Stats.dat` is the only save file the game has: the campaign, the ranks, the
 * achievements and the unlocks all live in it. `Levelsets.dat` is its sibling
 * cache of the level sets the game knows about. Neither is inside `data.dat`,
 * so the extract step copies them next to the level packs instead.
 *
 * Both files are **the player's**, not the game's, so an installation that has
 * never been played has none. That is not an error: the manifest comes back
 * empty (or with only the files that exist) and the API starts from a blank
 * profile.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<ProfileManifest>} The parsed files, keyed by the name of
 *   the file they came from.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildProfile(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildProfile: "config" must be a BuildConfig object.');
  }
  if (typeof config.gameOutDir !== 'string' || config.gameOutDir.length === 0) {
    throw new TypeError('buildProfile: "config.gameOutDir" must be a non-empty string.');
  }

  /** @type {ProfileManifest} */
  const files = {};

  const stats = join(config.gameOutDir, 'Stats.dat');
  if (await fileExists(stats)) {
    files.Stats = statsToJson(await readFile(stats));
  } else {
    blogger.log('No Stats.dat found; the dump will ship without a profile.');
  }

  const levelsets = join(config.gameOutDir, 'Levelsets.dat');
  if (await fileExists(levelsets)) {
    files.Levelsets = levelsetsToJson(await readFile(levelsets));
  } else {
    blogger.log('No Levelsets.dat found; the dump will ship without a level set cache.');
  }

  return files;
}
