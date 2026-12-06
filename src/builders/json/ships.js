import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger } from '../../logger.js';
import { coerceTree } from '../utils/coerce.js';
import { fileExists } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

const SHIP_SUFFIX = '.PlayerShipStyleSheet.txt';

/**
 * Parses every selectable player ship into its raw Reflexive tree.
 *
 * The tree mirrors the source file: keys keep their original name and order and
 * only numeric values are converted (see {@link coerceTree}).
 *
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, Ship>>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildShips(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildShips: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildShips: "config.assetsDir" must be a non-empty string.');
  }

  const shipRoot = join(config.assetsDir, 'Resources', 'Player Ship', 'Selectable Player Ships');

  /** @type {Record<string, Ship>} */
  const ships = {};

  if (!(await fileExists(shipRoot))) {
    blogger.log('No selectable player ships found.');
    return ships;
  }

  const entries = await readdir(shipRoot);

  for (const fileName of entries.sort()) {
    if (!fileName.endsWith(SHIP_SUFFIX)) continue;

    const key = fileName.slice(0, -SHIP_SUFFIX.length);
    const text = await readFile(join(shipRoot, fileName), 'latin1');

    ships[key] = /** @type {Ship} */ (coerceTree(parseReflexiveObjectText(text)));
  }

  blogger.log(`Parsed ${Object.keys(ships).length} selectable player ships.`);
  return ships;
}
