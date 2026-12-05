import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { stripExtension, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} PowerUp
 * @property {string} key
 * @property {string} class
 * @property {string} name
 * @property {string} specialtyName
 * @property {string} description
 * @property {string} sequence
 * @property {string} sound
 * @property {string} karma
 * @property {number} score
 * @property {number} dropSpeed
 * @property {number} weight
 * @property {string} cheat
 * @property {Record<string, any>} raw
 */

/**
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

  const powerUpRoot = path.join(config.assetsDir, 'Resources', 'Power Ups');

  /** @type {Record<string, PowerUp>} */
  const powerUps = {};

  for (const fullPath of walkFiles(powerUpRoot)) {
    if (!fullPath.toLowerCase().endsWith('.powerup')) continue;

    const key = stripExtension(path.basename(fullPath));
    const text = await fs.readFile(fullPath, 'latin1');
    const object = /** @type {Record<string, any>} */ (parseReflexiveObjectText(text));

    /** @type {PowerUp} */
    const item = {
      key,
      class: object.__class__ ?? '',
      name: object.Name ?? key,
      specialtyName: object['Specialty Name'] ?? '',
      description: object.Description ?? '',
      sequence: object['Primary Sequence'] ?? `Power Ups/${key}`,
      sound: object['Activation Sound'] ?? '',
      karma: object['Karma Type'] ?? 'Good Effect',
      score: Math.trunc(Number.parseFloat(object['Collection Score'] ?? 200) || 200),
      dropSpeed: Number.parseFloat(object['Drop Speed'] ?? 100) || 100,
      weight: Number.parseFloat(object['Occurrence Frequency Weighting'] ?? 1) || 1,
      cheat: object['Cheat Code'] ?? '',
      raw: object,
    };

    powerUps[key] = item;
    powerUps[key.toLowerCase()] = item;
  }

  blogger.log(
    `Parsed ${Object.keys(powerUps).length / 2} .PowerUp definitions.`,
  );
  return powerUps;
}