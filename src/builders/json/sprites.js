import { mkdir, readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import sharp from 'sharp';

import { blogger } from '#utils/logger.js';
import {
  fileExists,
  stripExtension,
  toPosixRelative,
  walkFiles,
} from '#builders/utils/fs-utils.js';
import { decodeDocument } from '#builders/utils/document.js';
import { decodeRicochet } from '#builders/utils/ricochet.js';
import { decodeImageStream } from '#builders/image/image-stream.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * Decodes every `.Frame` and `.Sequence` sprite into PNG files.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<Record<string, SpriteEntry>>} Sprites keyed by their logical path.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildSprites(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildSprites: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildSprites: "config.assetsDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('buildSprites: "config.outDir" must be a non-empty string.');
  }

  const cacheRoot = join(config.assetsDir, 'Cache');
  const spritesOut = join(config.outDir, 'sprites');
  await mkdir(spritesOut, { recursive: true });

  /**
   * Sprites keyed by their logical path.
   *
   * @type {Record<string, SpriteEntry>}
   */
  const manifest = {};
  let count = 0;

  for (const fullPath of walkFiles(cacheRoot)) {
    const extension = extname(fullPath).toLowerCase();
    if (extension !== '.frame' && extension !== '.sequence') continue;

    const relativeCache = toPosixRelative(cacheRoot, fullPath);
    const logicalKey = relativeCache.startsWith('Resources/')
      ? relativeCache.slice('Resources/'.length)
      : relativeCache;
    const logicalKeyNoExt = stripExtension(logicalKey);

    const buffer = await readFile(fullPath);

    /**
     * Metadata and hotspot of the current sprite.
     *
     * @type {{ metadata?: SpriteMetadata; hotspot?: [number, number] }}
     */
    const entry = {};

    /**
     * Image stream that follows the metadata.
     *
     * @type {Buffer}
     */
    let remainder;

    if (extension === '.sequence') {
      // A `.Sequence` is the shared Reflexive container followed by the image
      // stream, so the native codec decodes the metadata verbatim (keeping the
      // original keys, order and values) and the image starts right after it.
      const compressedSize = buffer.readUInt32LE(1);
      /**
       * Parsed `.Sequence` metadata.
       *
       * @type {SpriteMetadata}
       */
      const metadata = /** @type {SpriteMetadata} */ (
        /** @type {unknown} */ (
          decodeDocument('reflexive', decodeRicochet(buffer, fullPath).text, { label: fullPath })
        )
      );
      entry.metadata = metadata;
      remainder = buffer.subarray(9 + compressedSize);
    } else {
      // A `.Frame` has no text metadata: an 8-byte hotspot precedes the image.
      entry.hotspot = [buffer.readInt32LE(0), buffer.readInt32LE(4)];
      remainder = buffer.subarray(8);
    }

    const pngRelative = `${stripExtension(relativeCache)}.png`;
    const pngPath = join(spritesOut, pngRelative);
    const pngUrl = `assets/sprites/${pngRelative}`;

    /**
     * Dimensions of the decoded PNG, when it could be produced.
     *
     * @type {{ width: number, height: number } | null}
     */
    let size = null;

    if (await fileExists(pngPath)) {
      const metadata = await sharp(pngPath).metadata();
      size = { width: metadata.width ?? 0, height: metadata.height ?? 0 };
    } else {
      const decoded = await decodeImageStream(remainder);
      if (decoded !== null) {
        await mkdir(dirname(pngPath), { recursive: true });
        await sharp(decoded.data, {
          raw: { width: decoded.width, height: decoded.height, channels: 4 },
        })
          .png({ compressionLevel: 1 })
          .toFile(pngPath);
        size = { width: decoded.width, height: decoded.height };
      }
    }

    manifest[logicalKeyNoExt] = /** @type {SpriteEntry} */ ({
      ...entry,
      type: extension === '.sequence' ? 'sequence' : 'frame',
      key: logicalKeyNoExt,
      url: size === null ? null : pngUrl,
      sheetW: size?.width ?? 0,
      sheetH: size?.height ?? 0,
    });
    count += 1;
  }

  blogger.log(`Processed ${count} .Frame/.Sequence sprites.`);
  return manifest;
}
