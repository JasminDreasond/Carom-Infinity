import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

const AUDIO_EXTENSIONS = new Set(['.ogg', '.wav']);

/**
 * Copies audio and TTF fonts into the output directory.
 *
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, string>>} Map of logical audio keys to public URLs.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function copyAudioAndFonts(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('copyAudioAndFonts: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('copyAudioAndFonts: "config.assetsDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('copyAudioAndFonts: "config.outDir" must be a non-empty string.');
  }

  /** @type {Record<string, string>} */
  const audioManifest = {};

  for (const folder of ['Music', 'Sounds']) {
    const sourceRoot = path.join(config.assetsDir, folder);
    const targetRoot = path.join(config.outDir, folder.toLowerCase());

    await fs.rm(targetRoot, { recursive: true, force: true });

    // Copy the audio files one by one so the `vssver2.scc` source-control
    // indexes (handled by the `scc` builder) are not copied verbatim.
    for (const fullPath of walkFiles(sourceRoot)) {
      if (path.extname(fullPath).toLowerCase() === '.scc') continue;

      const relative = toPosixRelative(sourceRoot, fullPath);
      const target = path.join(targetRoot, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(fullPath, target);
    }

    for (const fullPath of walkFiles(targetRoot)) {
      if (!AUDIO_EXTENSIONS.has(path.extname(fullPath).toLowerCase())) continue;

      const relative = toPosixRelative(targetRoot, fullPath);
      const key = stripExtension(relative);
      const url = `assets/${folder.toLowerCase()}/${relative}`;

      audioManifest[`${folder}/${key}`] = url;
      audioManifest[key] = url;
      audioManifest[key.toLowerCase()] = url;
    }
  }

  const fontsSource = path.join(config.assetsDir, 'Resources', 'Fonts');
  const fontsTarget = path.join(config.outDir, 'fonts');
  await fs.mkdir(fontsTarget, { recursive: true });

  // The TTF files live in a `TRUE TYPES` sub-folder, so walk the whole tree
  // instead of only looking at the top level.
  for (const fullPath of walkFiles(fontsSource)) {
    if (path.extname(fullPath).toLowerCase() !== '.ttf') continue;

    const fileName = path.basename(fullPath);
    await fs.copyFile(fullPath, path.join(fontsTarget, fileName));

    const key = `fonts/${stripExtension(fileName)}`;
    audioManifest[key] = `assets/fonts/${fileName}`;
  }

  const uniqueCount = new Set(Object.values(audioManifest)).size;
  blogger.log(`Copied audio (${uniqueCount} files) and TTF fonts.`);
  return audioManifest;
}
