import { rm, mkdir, copyFile } from 'node:fs/promises';
import { join, dirname, extname } from 'node:path';

import { blogger } from '#utils/logger.js';
import { stripExtension, toPosixRelative, walkFiles } from '#builders/utils/fs-utils.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * The manifest produced by the `audio` builder.
 *
 * Keys are the logical audio names (`Music/<path>` or `Sounds/<path>`, without
 * the extension) and the values are the public URL of the copied file.
 *
 * @typedef {Record<string, AssetUrl>} AudioManifest
 */

const AUDIO_EXTENSIONS = new Set(['.ogg', '.wav']);

/**
 * Copies the `Music/` and `Sounds/` folders into the output directory.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<AudioManifest>} Map of logical audio keys to public URLs.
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

  /**
   * Logical audio keys mapped to their public URLs.
   *
   * @type {AudioManifest}
   */
  const audioManifest = {};

  for (const folder of ['Music', 'Sounds']) {
    const sourceRoot = join(config.assetsDir, folder);
    const targetRoot = join(config.outDir, folder.toLowerCase());

    await rm(targetRoot, { recursive: true, force: true });

    // Copy the audio files one by one so the `vssver2.scc` source-control
    // indexes (handled by the `scc` builder) are not copied verbatim.
    for (const fullPath of walkFiles(sourceRoot)) {
      if (extname(fullPath).toLowerCase() === '.scc') continue;

      const relative = toPosixRelative(sourceRoot, fullPath);
      const target = join(targetRoot, relative);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(fullPath, target);
    }

    for (const fullPath of walkFiles(targetRoot)) {
      if (!AUDIO_EXTENSIONS.has(extname(fullPath).toLowerCase())) continue;

      const relative = toPosixRelative(targetRoot, fullPath);
      const key = stripExtension(relative);
      const url = `assets/${folder.toLowerCase()}/${relative}`;

      audioManifest[`${folder}/${key}`] = url;
    }
  }

  const uniqueCount = new Set(Object.values(audioManifest)).size;
  blogger.log(`Copied ${uniqueCount} audio file(s).`);
  return audioManifest;
}
