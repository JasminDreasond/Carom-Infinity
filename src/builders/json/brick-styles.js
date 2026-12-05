import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {[number, number]} Point
 */

/**
 * @typedef {object} BrickStyle
 * @property {string} key
 * @property {string} class
 * @property {string} name
 * @property {number} score
 * @property {string} sequence
 * @property {string} switchingSequence
 * @property {string[]} hitImages
 * @property {string} destroyedSeq
 * @property {string} destroyedSound
 * @property {string} damagedSound
 * @property {string} indestructibleSound
 * @property {string} pickupSound
 * @property {string} pickupSeq
 * @property {number} explosionX
 * @property {number} explosionY
 * @property {number} explosionDelay
 * @property {Point[]} collisionPoly
 * @property {Point[]} gridPoly
 * @property {string} defaultTint
 * @property {Record<string, any>} raw
 */

/**
 * Parses a comma-separated list of coordinates into `[x, y]` pairs.
 *
 * @param {string} polygonString
 * @returns {Point[]}
 */
export function parsePolygon(polygonString) {
  if (typeof polygonString !== 'string' || polygonString.length === 0) return [];

  const numbers = polygonString
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => Number.parseFloat(value));

  /** @type {Point[]} */
  const points = [];
  for (let i = 0; i < numbers.length - 1; i += 2) {
    points.push([numbers[i], numbers[i + 1]]);
  }
  return points;
}

/**
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, BrickStyle>>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildBrickStyles(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildBrickStyles: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildBrickStyles: "config.assetsDir" must be a non-empty string.');
  }

  const stylesRoot = path.join(config.assetsDir, 'Resources', 'Brick Style Sheets');

  /** @type {Record<string, BrickStyle>} */
  const styles = {};

  for (const fullPath of walkFiles(stylesRoot)) {
    if (!fullPath.toLowerCase().endsWith('.brickstylesheet')) continue;

    const key = stripExtension(toPosixRelative(stylesRoot, fullPath));
    const text = await fs.readFile(fullPath, 'latin1');
    const object = /** @type {Record<string, any>} */ (parseReflexiveObjectText(text));

    let sequence = object['Primary Sequence'] ?? '';
    if (!sequence || sequence === '!None') {
      sequence =
        object['Idle Sequence'] ||
        object['Editor Sequence'] ||
        object['Editor Button Sequence'] ||
        '';
    }

    const hitImagesRaw = object['Hit Image'];
    let hitImages =
      hitImagesRaw !== null && typeof hitImagesRaw === 'object'
        ? hitImagesRaw['Hit Image'] ?? []
        : [];
    if (typeof hitImages === 'string') hitImages = [hitImages];

    /** @type {BrickStyle} */
    const item = {
      key,
      class: object.__class__ ?? 'CBrickStyleSheetNormal',
      name: object.Name ?? '',
      score: Math.trunc(Number.parseFloat(object.Score ?? 10) || 10),
      sequence,
      switchingSequence: object['Switching Sequence'] ?? '',
      hitImages,
      destroyedSeq: object['Destroyed Seq'] ?? object['Destroyed Sequence'] ?? '',
      destroyedSound: object['Destroyed Sound'] ?? 'Pop Brick',
      damagedSound: object['Damaged Sound'] ?? 'Damage',
      indestructibleSound: object['Indestructible Sound'] ?? 'Indestructible',
      pickupSound: object['Pickup Sound'] ?? 'Get Coin',
      pickupSeq: object['Pickup Seq'] ?? 'Effects/Ring Pickup',
      explosionX: Number.parseFloat(object['Explosion X Radius'] ?? 80) || 80,
      explosionY: Number.parseFloat(object['Explosion Y Radius'] ?? 80) || 80,
      explosionDelay: Number.parseFloat(object['Explosion Delay'] ?? 0.2) || 0.2,
      collisionPoly: parsePolygon(object['Collision Poly'] ?? ''),
      gridPoly: parsePolygon(object['Grid Polygon'] ?? ''),
      defaultTint: object['Default Tint'] ?? '255,255,255',
      raw: object,
    };

    styles[key] = item;
    styles[key.toLowerCase()] = item;
  }

  blogger.log(
    `Parsed ${Object.keys(styles).length / 2} .BrickStyleSheet definitions.`,
  );
  return styles;
}