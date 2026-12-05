import fs from 'node:fs/promises';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';

import { blogger } from '../../logger.js';
import { fileExists, stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';
import { decodeImageStream } from '../image/image-stream.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} SpriteFrame
 * @property {number} x
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {number} ox
 * @property {number} oy
 */

/**
 * @typedef {object} SpriteEntry
 * @property {'frame' | 'sequence'} type
 * @property {string} key
 * @property {string | null} [url]
 * @property {number} [sheetW]
 * @property {number} [sheetH]
 * @property {number} [fps]
 * @property {string} [blitType]
 * @property {number} [centerHotSpot]
 * @property {number} [blendedWithBlack]
 * @property {[number, number]} [hotspot]
 * @property {SpriteFrame[]} [frames]
 */

/**
 * Builds the centered frame rectangle used by single-frame sprites.
 *
 * @param {number} width
 * @param {number} height
 * @returns {SpriteFrame[]}
 */
function buildCenteredFrame(width, height) {
  return [
    {
      x: 0,
      y: 0,
      w: width,
      h: height,
      // Python's `-w // 2` is floor division, not truncation.
      ox: Math.floor(-width / 2),
      oy: Math.floor(-height / 2),
    },
  ];
}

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

  const cacheRoot = path.join(config.assetsDir, 'Cache');
  const spritesOut = path.join(config.outDir, 'sprites');
  await fs.mkdir(spritesOut, { recursive: true });

  /** @type {Record<string, SpriteEntry>} */
  const manifest = {};
  let count = 0;

  for (const fullPath of walkFiles(cacheRoot)) {
    const extension = path.extname(fullPath).toLowerCase();
    if (extension !== '.frame' && extension !== '.sequence') continue;

    const relativeCache = toPosixRelative(cacheRoot, fullPath);
    const logicalKey = relativeCache.startsWith('Resources/')
      ? relativeCache.slice('Resources/'.length)
      : relativeCache;
    const logicalKeyNoExt = stripExtension(logicalKey);

    const buffer = await fs.readFile(fullPath);

    /** @type {SpriteEntry} */
    const entry = {
      type: extension === '.sequence' ? 'sequence' : 'frame',
      key: logicalKeyNoExt,
    };

    /** @type {Buffer} */
    let remainder;

    if (extension === '.sequence') {
      const compressedSize = buffer.readUInt32LE(1);
      const metaText = inflateSync(buffer.subarray(9, 9 + compressedSize)).toString('latin1');
      const meta = /** @type {Record<string, any>} */ (parseReflexiveObjectText(metaText));
      remainder = buffer.subarray(9 + compressedSize);

      const sequencePart = meta.CSequence ?? {};
      const infoPart = meta.CSequenceFrameInfoList ?? {};

      entry.fps = Number.parseFloat(infoPart.FPS ?? sequencePart['Frames Per Second'] ?? 15);
      entry.blitType = sequencePart['Blit Type'] ?? 'Transparent Mask';
      entry.centerHotSpot = Number.parseInt(sequencePart['Center Hot Spot'] ?? 1, 10);
      entry.blendedWithBlack = Number.parseInt(sequencePart['Blended With Black'] ?? 0, 10);

      const rawFrames = infoPart['Frame Infos']?.['Frame Info'] ?? [];
      const frameList = Array.isArray(rawFrames) ? rawFrames : [rawFrames];

      /** @type {SpriteFrame[]} */
      const frames = [];
      for (const frame of frameList) {
        if (frame === null || typeof frame !== 'object') continue;
        const left = Number.parseInt(frame.Left ?? 0, 10);
        const top = Number.parseInt(frame.Top ?? 0, 10);
        const right = Number.parseInt(frame.Right ?? 0, 10);
        const bottom = Number.parseInt(frame.Bottom ?? 0, 10);
        frames.push({
          x: left,
          y: top,
          w: right - left,
          h: bottom - top,
          ox: Number.parseInt(frame.UpperLeftXOffset ?? 0, 10),
          oy: Number.parseInt(frame.UpperLeftYOffset ?? 0, 10),
        });
      }
      entry.frames = frames;
    } else {
      const hotX = buffer.readInt32LE(0);
      const hotY = buffer.readInt32LE(4);
      remainder = buffer.subarray(8);
      entry.hotspot = [hotX, hotY];
    }

    const pngRelative = `${stripExtension(relativeCache)}.png`;
    const pngPath = path.join(spritesOut, pngRelative);
    const pngUrl = `assets/sprites/${pngRelative}`;

    /** @type {{ width: number, height: number } | null} */
    let size = null;

    if (await fileExists(pngPath)) {
      const metadata = await sharp(pngPath).metadata();
      size = { width: metadata.width ?? 0, height: metadata.height ?? 0 };
    } else {
      const decoded = await decodeImageStream(remainder);
      if (decoded !== null) {
        await fs.mkdir(path.dirname(pngPath), { recursive: true });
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
      if (extension === '.frame') {
        entry.frames = buildCenteredFrame(size.width, size.height);
      }
    } else {
      entry.url = null;
      entry.sheetW = 0;
      entry.sheetH = 0;
      entry.frames = [];
    }

    manifest[logicalKeyNoExt] = entry;
    manifest[logicalKeyNoExt.toLowerCase()] = entry;
    count += 1;
  }

  blogger.log(`Processed ${count} .Frame/.Sequence sprites.`);
  return manifest;
}
