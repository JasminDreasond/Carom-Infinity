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
 * Parses every `.BrickStyleSheet` file into its raw Reflexive tree.
 *
 * The tree mirrors the source file: keys keep their original name and order and
 * only numeric values are converted (see {@link coerceTree}).
 *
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

  const stylesRoot = join(config.assetsDir, 'Resources', 'Brick Style Sheets');

  /** @type {Record<string, BrickStyle>} */
  const styles = {};

  for (const fullPath of walkFiles(stylesRoot)) {
    if (!fullPath.toLowerCase().endsWith('.brickstylesheet')) continue;

    const key = stripExtension(toPosixRelative(stylesRoot, fullPath));
    const text = await readFile(fullPath, 'latin1');

    styles[key] = /** @type {BrickStyle} */ (coerceTree(parseReflexiveObjectText(text)));
  }

  blogger.log(`Parsed ${Object.keys(styles).length} .BrickStyleSheet definitions.`);
  return styles;
}
