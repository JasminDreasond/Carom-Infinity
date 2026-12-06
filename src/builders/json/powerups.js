import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger } from '../../logger.js';
import { coerceTree } from '../utils/coerce.js';
import { stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * Parses every `.PowerUp` file into its raw Reflexive tree.
 *
 * The tree mirrors the source file: keys keep their original name and order and
 * only numeric values are converted (see {@link coerceTree}).
 *
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, PowerUp>>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildPowerUps(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildPowerUps: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildPowerUps: "config.assetsDir" must be a non-empty string.');
  }

  const powerUpRoot = join(config.assetsDir, 'Resources', 'Power Ups');

  /** @type {Record<string, PowerUp>} */
  const powerUps = {};

  for (const fullPath of walkFiles(powerUpRoot)) {
    if (!fullPath.toLowerCase().endsWith('.powerup')) continue;

    const key = stripExtension(toPosixRelative(powerUpRoot, fullPath));
    const text = await readFile(fullPath, 'latin1');

    powerUps[key] = /** @type {PowerUp} */ (coerceTree(parseReflexiveObjectText(text)));
  }

  blogger.log(`Parsed ${Object.keys(powerUps).length} .PowerUp definitions.`);
  return powerUps;
}
