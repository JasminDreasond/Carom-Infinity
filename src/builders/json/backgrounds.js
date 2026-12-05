import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} Background
 * @property {string} key
 * @property {string} backgroundImage
 * @property {string} midgroundImage
 * @property {string} foregroundImage
 * @property {string} music
 * @property {string} ambient
 * @property {string} shadowOffset
 * @property {Record<string, any>} spriteGenerators
 * @property {string} exampleBrick
 */

/**
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, Background>>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildBackgrounds(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildBackgrounds: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildBackgrounds: "config.assetsDir" must be a non-empty string.');
  }

  const resourcesRoot = path.join(config.assetsDir, 'Resources');
  const envRoot = path.join(resourcesRoot, 'Environments');

  /** @type {Record<string, Background>} */
  const backgrounds = {};

  for (const fullPath of walkFiles(envRoot)) {
    if (!fullPath.toLowerCase().endsWith('.background')) continue;

    const key = stripExtension(toPosixRelative(resourcesRoot, fullPath));
    const text = await fs.readFile(fullPath, 'latin1');
    const object = /** @type {Record<string, any>} */ (parseReflexiveObjectText(text));
    const music = object['Music Tracks'];
    const hasMusic = music !== null && typeof music === 'object';

    /** @type {Background} */
    const entry = {
      key,
      backgroundImage: object['Background Image'] ?? '',
      midgroundImage: object['Midground Image'] ?? '',
      foregroundImage: object['Foreground Image'] ?? '',
      music: hasMusic ? music['Full Mix Song'] ?? '' : '',
      ambient: hasMusic ? music['Ambient Song'] ?? '' : '',
      shadowOffset: object['Shadow Offset'] ?? '10,10',
      spriteGenerators: object['Sprite Generators'] ?? {},
      exampleBrick: object['Example Brick Sequence'] ?? '',
    };

    backgrounds[key] = entry;
    backgrounds[key.toLowerCase()] = entry;
  }

  blogger.log(
    `Parsed ${Object.keys(backgrounds).length / 2} .Background definitions.`,
  );
  return backgrounds;
}