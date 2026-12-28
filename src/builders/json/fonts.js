import { copyFile, mkdir } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import { blogger } from '#utils/logger.js';
import { stripExtension, walkFiles } from '#builders/utils/fs-utils.js';
import { buildDocuments } from '#builders/json/documents.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * The manifest produced by the `fonts` builder.
 *
 * It mixes two kinds of entries under a single folder:
 *
 * - `CFont` documents (`.font.txt`), kept as the `ReflexiveDocument` wrapper
 *   that every `documents.js` builder emits;
 * - the copied TTF files, stored as the public URL of the font.
 *
 * @typedef {Record<string, ReflexiveDocument | AssetUrl>} FontManifest
 */

/**
 * The `.font.txt` documents that describe a `CFont`.
 *
 * This lives here (instead of `DOCUMENT_TYPES`) because the `fonts` builder also
 * copies the TTF files themselves, so it needs its own `run` function.
 *
 * @type {import('#builders/json/documents.js').DocumentType}
 */
export const FONT_DOCUMENT_TYPE = {
  name: 'fonts',
  dir: 'fonts',
  aliases: ['font'],
  suffixes: ['.font.txt'],
  label: '.font',
};

/**
 * Builds `data/fonts/`:
 *
 * - one JSON file per `.font.txt` (the `CFont` definitions), and
 * - one JSON file per TTF file, holding its public `assets/fonts/*.ttf` URL.
 *
 * Keeping both under `data/fonts/` (instead of nesting the TTF URLs under
 * `data/audio/`) means every font-related file lives in a single, predictable
 * folder.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<FontManifest>} Map of font keys to their document or public URL.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildFonts(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildFonts: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildFonts: "config.assetsDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('buildFonts: "config.outDir" must be a non-empty string.');
  }

  // 1. The `CFont` definitions, keyed by their path under `Resources/`.
  /**
   * Font documents merged with the copied TTF URLs.
   *
   * @type {FontManifest}
   */
  const manifest = { ...(await buildDocuments(config, FONT_DOCUMENT_TYPE)) };

  // 2. The TTF files themselves, exposed as `assets/fonts/<name>.ttf`.
  const fontsSource = join(config.assetsDir, 'Resources', 'Fonts');
  const fontsTarget = join(config.outDir, 'fonts');
  await mkdir(fontsTarget, { recursive: true });

  // The TTF files live in a `TRUE TYPES` sub-folder, so walk the whole tree
  // instead of only looking at the top level.
  let copied = 0;
  for (const fullPath of walkFiles(fontsSource)) {
    if (extname(fullPath).toLowerCase() !== '.ttf') continue;

    const fileName = basename(fullPath);
    await copyFile(fullPath, join(fontsTarget, fileName));

    manifest[stripExtension(fileName)] = `assets/fonts/${fileName}`;
    copied += 1;
  }

  blogger.log(`Copied ${copied} TTF font(s).`);
  return manifest;
}
