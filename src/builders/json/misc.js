import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger } from '../../logger.js';
import { coerceTree } from '../utils/coerce.js';
import { fileExists } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * Parses the plain-text `Credits.txt` script. Every non-empty line is kept in
 * order; `//` lines are comments and `FRAME:` lines reference a texture.
 *
 * @param {string} text Raw `Credits.txt` contents.
 * @returns {Array<{ type: 'frame' | 'text'; value: string }>} Parsed lines, in order.
 */
export function parseCredits(text) {
  /**
   * Parsed lines, in order.
   *
   * @type {Array<{ type: 'frame' | 'text'; value: string }>}
   */
  const lines = [];

  for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith('//')) continue;

    if (line.toLowerCase().startsWith('frame:')) {
      lines.push({ type: 'frame', value: line.slice('frame:'.length).trim() });
    } else {
      lines.push({ type: 'text', value: line });
    }
  }

  return lines;
}

/**
 * Collects the loose metadata files that live at the root of the `assets`
 * folder instead of inside `Resources/`.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<MiscManifest>} Parsed loose metadata, keyed by name.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildMisc(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildMisc: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildMisc: "config.assetsDir" must be a non-empty string.');
  }

  /**
   * Parsed loose metadata, keyed by name.
   *
   * @type {MiscManifest}
   */
  const manifest = {};

  const creditsPath = join(config.assetsDir, 'Credits.txt');
  if (await fileExists(creditsPath)) {
    manifest.credits = parseCredits(await readFile(creditsPath, 'latin1'));
  }

  const affiliatePath = join(config.assetsDir, 'Affiliate.txt');
  if (await fileExists(affiliatePath)) {
    const text = await readFile(affiliatePath, 'latin1');
    manifest.affiliate = coerceTree(parseReflexiveObjectText(text));
  }

  const count = Object.keys(manifest).length;
  blogger.log(`Parsed ${count} loose metadata file(s).`);
  return manifest;
}
