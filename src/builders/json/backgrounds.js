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
 * Parses every `.Background` file into its raw Reflexive tree.
 *
 * The tree mirrors the source file: keys keep their original name and order and
 * only numeric values are converted (see {@link coerceTree}).
 *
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

  const resourcesRoot = join(config.assetsDir, 'Resources');
  const envRoot = join(resourcesRoot, 'Environments');

  /** @type {Record<string, Background>} */
  const backgrounds = {};

  for (const fullPath of walkFiles(envRoot)) {
    if (!fullPath.toLowerCase().endsWith('.background')) continue;

    const key = stripExtension(toPosixRelative(resourcesRoot, fullPath));
    const text = await readFile(fullPath, 'latin1');

    backgrounds[key] = /** @type {Background} */ (coerceTree(parseReflexiveObjectText(text)));
  }

  blogger.log(`Parsed ${Object.keys(backgrounds).length} .Background definitions.`);
  return backgrounds;
}
