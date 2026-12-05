import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} Ship
 * @property {string} key
 * @property {string} name
 * @property {string} sequence
 * @property {string} bigSequence
 * @property {string} iconSequence
 * @property {number} largerEngines
 * @property {string[]} specialties
 * @property {string} description
 */

const SHIP_SUFFIX = '.PlayerShipStyleSheet.txt';

/**
 * @param {BuildConfig} config
 * @returns {Promise<Ship[]>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildShips(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildShips: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildShips: "config.assetsDir" must be a non-empty string.');
  }

  const shipRoot = path.join(
    config.assetsDir,
    'Resources',
    'Player Ship',
    'Selectable Player Ships',
  );

  const entries = await fs.readdir(shipRoot);

  /** @type {Ship[]} */
  const ships = [];

  for (const fileName of entries.sort()) {
    if (!fileName.endsWith(SHIP_SUFFIX)) continue;

    const key = fileName.slice(0, -SHIP_SUFFIX.length);
    const text = await fs.readFile(path.join(shipRoot, fileName), 'latin1');
    const object = /** @type {Record<string, any>} */ (parseReflexiveObjectText(text));

    let specialties = object['Ship Specialty Power-Ups']?.['Ship Specialty Power-Up'] ?? [];
    if (typeof specialties === 'string') specialties = [specialties];

    ships.push({
      key,
      name: key.replace(' Player Ship', ''),
      sequence: object['Ship Sequence'] ?? `Player Ship/Selectable Player Ships/${key}`,
      bigSequence: `Player Ship/Main Menu Ships/Big ${key}`,
      iconSequence: `Player Ship/Main Menu Ships/Icon ${key}`,
      largerEngines: Number.parseInt(object['Ship Has Larger Engines'] ?? 0, 10) || 0,
      specialties,
      description: object['Ship Specialty Description'] ?? '',
    });
  }

  blogger.log(`Parsed ${ships.length} selectable player ships.`);
  return ships;
}
