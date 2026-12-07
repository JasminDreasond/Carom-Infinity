import { mkdir, readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import sharp from 'sharp';

import { blogger } from '../../logger.js';
import { fileExists, stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { ricochetToJson } from '../utils/ricochet.js';
import { decodeImageStream } from '../image/image-stream.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @param {BuildConfig} config
 * @returns {Promise<Record<string, SpriteEntry>>}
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

  /** @type {Record<string, SpriteEntry>} */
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

    /** @type {SpriteEntry} */
    const entry = {
      type: extension === '.sequence' ? 'sequence' : 'frame',
      key: logicalKeyNoExt,
    };

    /** @type {Buffer} */
    let remainder;

    if (extension === '.sequence') {
      // A `.Sequence` is the shared Reflexive container followed by the image
      // stream, so the native codec decodes the metadata verbatim (keeping the
      // original keys, order and values) and the image starts right after it.
      const compressedSize = buffer.readUInt32LE(1);
      entry.metadata = /** @type {ReflexiveObject} */ (ricochetToJson(buffer, fullPath));
      remainder = buffer.subarray(9 + compressedSize);
    } else {
      // A `.Frame` has no text metadata: an 8-byte hotspot precedes the image.
      entry.hotspot = [buffer.readInt32LE(0), buffer.readInt32LE(4)];
      remainder = buffer.subarray(8);
    }

    const pngRelative = `${stripExtension(relativeCache)}.png`;
    const pngPath = join(spritesOut, pngRelative);
    const pngUrl = `assets/sprites/${pngRelative}`;

    /** @type {{ width: number, height: number } | null} */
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

    if (size !== null) {
      entry.url = pngUrl;
      entry.sheetW = size.width;
      entry.sheetH = size.height;
    } else {
      entry.url = null;
      entry.sheetW = 0;
      entry.sheetH = 0;
    }

    manifest[logicalKeyNoExt] = entry;
    count += 1;
  }

  blogger.log(`Processed ${count} .Frame/.Sequence sprites.`);
  return manifest;
}
