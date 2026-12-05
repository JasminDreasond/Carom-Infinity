import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

import { blogger, logWarn } from '../../logger.js';
import { toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { isScc, parseScc } from '../utils/scc.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} SccManifestEntry
 * @property {string} path Path of the `.scc` file, relative to the assets folder.
 * @property {number} version Format version (always `1` in the retail data).
 * @property {string} signature File signature, as a `0x`-prefixed hex string.
 * @property {string} guid 12-byte GUID, as a lower-case hex string.
 * @property {string} root Source-control root the folder was built from.
 * @property {import('../utils/scc.js').SccEntry[]} entries One entry per file.
 */

/**
 * Decodes every `vssver2.scc` file shipped with the game.
 *
 * These are Visual SourceSafe metadata files that the original build process
 * dropped next to the assets. They are not used at runtime, but they leak the
 * original folder layout and file list, so they are exposed as JSON instead of
 * being copied verbatim into `public/assets`.
 *
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, SccManifestEntry>>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildScc(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildScc: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildScc: "config.assetsDir" must be a non-empty string.');
  }

  /** @type {Record<string, SccManifestEntry>} */
  const manifest = {};

  let count = 0;

  for (const fullPath of walkFiles(config.assetsDir)) {
    if (extname(fullPath).toLowerCase() !== '.scc') continue;

    const buffer = await readFile(fullPath);
    if (!isScc(buffer)) continue;

    const relative = toPosixRelative(config.assetsDir, fullPath);
    const parsed = parseScc(buffer);

    manifest[relative] = { path: relative, ...parsed };
    count += 1;
  }

  if (count === 0) {
    logWarn(
      'No .scc source-control index files found. Not every edition of the game ships them, so data/scc.json is empty.',
    );
  } else {
    blogger.log(`Parsed ${count} .scc source-control index file(s).`);
  }

  return manifest;
}
