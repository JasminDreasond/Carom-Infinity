import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger } from '#utils/logger.js';
import { fileExists } from '#builders/utils/fs-utils.js';
import { statsToJson } from '#builders/utils/stats.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * Reads the player profile.
 *
 * `Stats.dat` is the only save file the game has, and it is the one document
 * the dump cannot be built without: the campaign, the ranks, the achievements
 * and the unlocks all live in it. It is not inside `data.dat`, so the extract
 * step copies it next to the level packs instead.
 *
 * The profile is **the player's**, not the game's, so an installation that has
 * never been played has none. That is not an error: the manifest comes back
 * empty and the API starts from a blank profile.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<Record<string, Record<string, any>>>} The parsed profile,
 *   keyed by the name of the file it came from.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildProfile(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildProfile: "config" must be a BuildConfig object.');
  }
  if (typeof config.gameOutDir !== 'string' || config.gameOutDir.length === 0) {
    throw new TypeError('buildProfile: "config.gameOutDir" must be a non-empty string.');
  }

  const source = join(config.gameOutDir, 'Stats.dat');

  if (!(await fileExists(source))) {
    blogger.log('No Stats.dat found; the dump will ship without a profile.');

    return {};
  }

  const buffer = await readFile(source);

  return { Stats: statsToJson(buffer) };
}
