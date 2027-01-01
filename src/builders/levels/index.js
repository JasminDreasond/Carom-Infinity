import sharp from 'sharp';

import { decodeRicochet, jsonToRicochet, ricochetToJson } from '#builders/utils/ricochet.js';
import {
  decodeThumbnailBlock,
  detectImageMime,
  encodeThumbnailBlock,
} from '#builders/utils/thumbnail.js';

export { detectImageMime };

/**
 * Summary of one level inside a level file.
 *
 * @typedef {object} LevelInfo
 * @property {number} index Zero-based position in the file.
 * @property {number} number One-based position in the file.
 * @property {string} name `Display Name` of the round.
 * @property {string} author `Author` of the round.
 * @property {string} source `Source` of the round.
 * @property {string} background `Background Type` of the round.
 * @property {string} music `Music To Play` when it is a plain string.
 * @property {number} brickCount Number of bricks in the round.
 * @property {{ mime: string, bytes: number, width: number | null, height: number | null } | null} thumbnail
 *   Thumbnail metadata, or `null` when the round has no thumbnail.
 */

/**
 * Result of a thumbnail extraction.
 *
 * @typedef {object} ExtractedThumbnail
 * @property {LevelInfo} level Level the thumbnail belongs to.
 * @property {Buffer} data Raw image bytes.
 * @property {string} mime Image MIME type.
 */

/**
 * Returns the rounds of a parsed level file.
 *
 * @param {ReflexiveObject} json Parsed level file.
 * @returns {ReflexiveObject[]} The rounds.
 */
function roundsOf(json) {
  if (json.__class__ === 'CRoundSetUserMade') {
    const list = json['Round List'];

    if (list === null || typeof list !== 'object' || Array.isArray(list)) return [];

    const rounds = /** @type {ReflexiveObject} */ (list).Round;
    if (rounds === undefined) return [];

    const items = Array.isArray(rounds) ? rounds : [rounds];

    return /** @type {ReflexiveObject[]} */ (
      items.filter((round) => round !== null && typeof round === 'object' && !Array.isArray(round))
    );
  }

  return json.__class__ === 'CBrickLayout' ? [json] : [];
}

/**
 * Counts the bricks of a round.
 *
 * @param {ReflexiveObject} round Parsed round.
 * @returns {number} Number of bricks.
 */
function countBricks(round) {
  const bricks = round.Bricks;
  if (bricks === null || typeof bricks !== 'object' || Array.isArray(bricks)) return 0;

  const items = bricks.Brick;
  if (items === undefined) return 0;

  return Array.isArray(items) ? items.length : 1;
}

/**
 * Reads the dimensions of the image formats the game uses for thumbnails.
 *
 * @param {Uint8Array} bytes Image bytes.
 * @returns {{ width: number | null, height: number | null }} Dimensions.
 */
function imageSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }

  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;

    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }

      const marker = bytes[offset + 1];

      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }

      const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
      const isSof =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

      if (isSof) {
        return {
          height: (bytes[offset + 5] << 8) | bytes[offset + 6],
          width: (bytes[offset + 7] << 8) | bytes[offset + 8],
        };
      }

      offset += 2 + length;
    }
  }

  return { width: null, height: null };
}

/**
 * Describes a thumbnail block.
 *
 * @param {unknown} block Parsed `Compressed Thumbnail` value.
 * @returns {{ mime: string, bytes: number, width: number | null, height: number | null } | null} Metadata.
 */
function thumbnailInfo(block) {
  const data = decodeThumbnailBlock(block);
  if (data === undefined) return null;

  return {
    mime: detectImageMime(data),
    bytes: data.byteLength,
    ...imageSize(data),
  };
}

/**
 * Builds the public summary of one round.
 *
 * @param {ReflexiveObject} round Parsed round.
 * @param {number} index Zero-based index.
 * @returns {LevelInfo} The summary.
 */
function summarize(round, index) {
  const thumbnail = thumbnailInfo(round['Compressed Thumbnail']);

  return {
    index,
    number: index + 1,
    name: String(round['Display Name'] ?? ''),
    author: String(round.Author ?? ''),
    source: String(round.Source ?? ''),
    background: String(round['Background Type'] ?? ''),
    music: typeof round['Music To Play'] === 'string' ? round['Music To Play'] : '',
    brickCount: countBricks(round),
    thumbnail,
  };
}

/**
 * Reads and validates a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string} [label] Name used in error messages.
 * @returns {{ json: ReflexiveObject, format: 'pack' | 'round', compressed: boolean }} Parsed file.
 */
export function readLevelFile(input, label = 'level') {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const { compressed } = decodeRicochet(buffer, label);
  const json = ricochetToJson(buffer, label);

  return {
    json,
    format: json.__class__ === 'CRoundSetUserMade' ? 'pack' : 'round',
    compressed,
  };
}

/**
 * Lists every level in a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string} [label] Name used in error messages.
 * @returns {LevelInfo[]} The levels, in file order.
 */
export function listLevels(input, label = 'level') {
  const { json } = readLevelFile(input, label);

  return roundsOf(json).map(summarize);
}

/**
 * Returns the editable metadata of a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string} [label] Name used in error messages.
 * @returns {{ format: 'pack' | 'round', compressed: boolean, rootClass: string, metadata: Record<string, unknown> }} Metadata.
 */
export function getLevelPackMetadata(input, label = 'level') {
  const { json, format, compressed } = readLevelFile(input, label);
  /** @type {Record<string, unknown>} */
  const metadata = {};

  for (const [key, value] of Object.entries(json)) {
    if (key === '__class__' || key === 'Round List' || key === 'Bricks') continue;
    metadata[key] = value;
  }

  return {
    format,
    compressed,
    rootClass: String(json.__class__ ?? ''),
    metadata,
  };
}

/**
 * Applies a `key=value` patch to an object. `null` deletes the key.
 *
 * @param {ReflexiveObject} target Object to mutate.
 * @param {Record<string, unknown>} patch Values to set or delete.
 * @returns {void}
 */
function applyPatch(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__class__') throw new Error('The "__class__" field cannot be edited.');

    if (value === null || value === undefined) delete target[key];
    else target[key] = /** @type {ReflexiveValue} */ (value);
  }
}

/**
 * Updates the top-level metadata of a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {Record<string, unknown>} patch Values to set; `null` deletes the key.
 * @param {{ label?: string }} [options] Options.
 * @returns {{ buffer: Buffer, metadata: Record<string, unknown> }} Updated file.
 */
export function updateLevelPackMetadata(input, patch, options = {}) {
  const label = options.label ?? 'level';
  const { json, compressed } = readLevelFile(input, label);

  applyPatch(json, patch);

  const buffer = jsonToRicochet(json, { compress: compressed });

  return { buffer, metadata: getLevelPackMetadata(buffer, label).metadata };
}

/**
 * Returns one level with its full parsed data.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string | number} selector Zero-based index or level name.
 * @param {string} [label] Name used in error messages.
 * @returns {LevelInfo & { data: ReflexiveObject }} The level.
 */
export function getLevel(input, selector, label = 'level') {
  const { json } = readLevelFile(input, label);
  const rounds = roundsOf(json);
  const levels = rounds.map(summarize);
  const level = resolveLevel(levels, selector);

  return { ...level, data: rounds[level.index] };
}

/**
 * Updates arbitrary fields of one level.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string | number} selector Zero-based index or level name.
 * @param {Record<string, unknown>} patch Values to set; `null` deletes the key.
 * @param {{ label?: string }} [options] Options.
 * @returns {{ buffer: Buffer, level: LevelInfo }} Updated file.
 */
export function updateLevel(input, selector, patch, options = {}) {
  const label = options.label ?? 'level';
  const { json, compressed } = readLevelFile(input, label);
  const rounds = roundsOf(json);
  const level = resolveLevel(rounds.map(summarize), selector);

  applyPatch(rounds[level.index], patch);

  return {
    buffer: jsonToRicochet(json, { compress: compressed }),
    level: summarize(rounds[level.index], level.index),
  };
}

/**
 * Replaces the rounds of a level pack, keeping its list metadata in sync.
 *
 * @param {ReflexiveObject} json Parsed level pack.
 * @param {ReflexiveObject[]} rounds New rounds.
 * @returns {void}
 */
function setRounds(json, rounds) {
  if (json.__class__ !== 'CRoundSetUserMade') {
    throw new Error('This operation requires a level pack (.RicochetI or .RicochetLW).');
  }

  const list = json['Round List'];
  if (list === null || typeof list !== 'object' || Array.isArray(list)) {
    throw new Error('The level pack has no Round List.');
  }

  const container = /** @type {ReflexiveObject} */ (list);

  if (rounds.length === 0) {
    delete container.Round;
    delete container['Item Count'];
    return;
  }

  if (rounds.length === 1) {
    container.Round = rounds[0];
    container['Item Count'] = 1;
    return;
  }

  container.Round = rounds;
  container['Item Count'] = rounds.length;
}

/**
 * Adds a level to a level pack.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {{ name?: string, author?: string, background?: string, index?: number, from?: string | number, patch?: Record<string, unknown>, label?: string }} [options] Options.
 * @returns {{ buffer: Buffer, index: number, level: LevelInfo }} Updated file.
 */
export function addLevel(input, options = {}) {
  const label = options.label ?? 'level';
  const { json, compressed } = readLevelFile(input, label);

  if (json.__class__ !== 'CRoundSetUserMade') {
    throw new Error('Levels can only be added to a level pack (.RicochetI or .RicochetLW).');
  }

  const rounds = [...roundsOf(json)];
  const template =
    options.from === undefined
      ? undefined
      : rounds[resolveLevel(rounds.map(summarize), options.from).index];
  const round = template === undefined ? { __class__: 'CBrickLayout' } : structuredClone(template);

  if (template === undefined) {
    round['Display Name'] = options.name ?? 'New Level';
    round.Author = options.author ?? '';
    round['Background Type'] = options.background ?? 'Environments/!None';
    round.Bricks = { __class__: 'Array' };
  } else {
    if (options.name !== undefined) round['Display Name'] = options.name;
    if (options.author !== undefined) round.Author = options.author;
    if (options.background !== undefined) round['Background Type'] = options.background;
  }

  if (options.patch !== undefined) applyPatch(round, options.patch);

  if (options.index !== undefined && !Number.isFinite(options.index)) {
    throw new Error('The level index must be a number.');
  }

  const index =
    options.index === undefined
      ? rounds.length
      : Math.min(Math.max(0, Math.trunc(options.index)), rounds.length);

  rounds.splice(index, 0, round);
  setRounds(json, rounds);

  return {
    buffer: jsonToRicochet(json, { compress: compressed }),
    index,
    level: summarize(round, index),
  };
}

/**
 * Removes one level from a level pack.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string | number} selector Zero-based index or level name.
 * @param {{ label?: string }} [options] Options.
 * @returns {{ buffer: Buffer, removed: LevelInfo, remaining: number }} Updated file.
 */
export function removeLevel(input, selector, options = {}) {
  const label = options.label ?? 'level';
  const { json, compressed } = readLevelFile(input, label);

  if (json.__class__ !== 'CRoundSetUserMade') {
    throw new Error('Levels can only be removed from a level pack (.RicochetI or .RicochetLW).');
  }

  const rounds = [...roundsOf(json)];
  const level = resolveLevel(rounds.map(summarize), selector);

  if (rounds.length <= 1) {
    throw new Error('A level pack must contain at least one level.');
  }

  rounds.splice(level.index, 1);
  setRounds(json, rounds);

  return {
    buffer: jsonToRicochet(json, { compress: compressed }),
    removed: level,
    remaining: rounds.length,
  };
}

/**
 * Resolves a level selector (zero-based index or name) to a level.
 *
 * @param {readonly LevelInfo[]} levels Levels of the file.
 * @param {string | number} selector Zero-based index or level name.
 * @returns {LevelInfo} The matching level.
 * @throws {Error} When no level matches or the name is ambiguous.
 */
export function resolveLevel(levels, selector) {
  const text = String(selector).trim();

  if (text.length === 0) throw new Error('A level index or name is required.');

  if (/^\d+$/.test(text)) {
    const index = Number.parseInt(text, 10);
    const level = levels[index];

    if (level !== undefined) return level;
  }

  const needle = text.toLowerCase();
  const exact = levels.filter((level) => level.name.toLowerCase() === needle);

  if (exact.length === 1) return exact[0];

  const partial = levels.filter((level) => level.name.toLowerCase().includes(needle));

  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new Error(
      `Level name ${JSON.stringify(text)} is ambiguous: ${partial
        .map((level) => `#${level.index} ${level.name}`)
        .join(', ')}`,
    );
  }

  throw new Error(`No level matches ${JSON.stringify(text)}.`);
}

/**
 * Extracts one thumbnail from a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string | number} selector Zero-based index or level name.
 * @param {string} [label] Name used in error messages.
 * @returns {ExtractedThumbnail} The thumbnail and its level.
 * @throws {Error} When the level has no thumbnail.
 */
export function extractThumbnail(input, selector, label = 'level') {
  const { json } = readLevelFile(input, label);
  const rounds = roundsOf(json);
  const level = resolveLevel(rounds.map(summarize), selector);
  const data = decodeThumbnailBlock(rounds[level.index]['Compressed Thumbnail']);

  if (data === undefined) {
    throw new Error(`Level #${level.index} (${level.name || 'untitled'}) has no thumbnail.`);
  }

  return { level, data: Buffer.from(data), mime: detectImageMime(data) };
}

/**
 * Extracts every thumbnail from a level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string} [label] Name used in error messages.
 * @returns {ExtractedThumbnail[]} The thumbnails, in file order.
 */
export function extractThumbnails(input, label = 'level') {
  const { json } = readLevelFile(input, label);

  return roundsOf(json).flatMap((round, index) => {
    const data = decodeThumbnailBlock(round['Compressed Thumbnail']);

    return data === undefined
      ? []
      : [
          {
            level: summarize(round, index),
            data: Buffer.from(data),
            mime: detectImageMime(data),
          },
        ];
  });
}

/**
 * Validates an image and normalises it to JPEG when necessary.
 *
 * @param {Buffer | Uint8Array} input Raw image bytes.
 * @param {{ quality?: number }} [options] JPEG quality used when converting.
 * @returns {Promise<{ data: Buffer, mime: string, width: number | null, height: number | null }>} Prepared image.
 */
export async function prepareThumbnail(input, options = {}) {
  const source = Buffer.isBuffer(input) ? input : Buffer.from(input);

  if (source.byteLength === 0) throw new Error('The thumbnail image is empty.');

  let metadata;

  try {
    metadata = await sharp(source, { failOn: 'error' }).metadata();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`The thumbnail is not a valid image: ${message}`);
  }

  if (metadata.format === 'jpeg') {
    return {
      data: source,
      mime: 'image/jpeg',
      width: metadata.width ?? null,
      height: metadata.height ?? null,
    };
  }

  const data = await sharp(source)
    .jpeg({ quality: options.quality ?? 90 })
    .toBuffer();
  const converted = await sharp(data).metadata();

  return {
    data,
    mime: 'image/jpeg',
    width: converted.width ?? null,
    height: converted.height ?? null,
  };
}

/**
 * Replaces the thumbnail of one level and re-encodes the level file.
 *
 * @param {Buffer | Uint8Array} input Raw level file.
 * @param {string | number} selector Zero-based index or level name.
 * @param {Buffer | Uint8Array} image New thumbnail image.
 * @param {{ label?: string, quality?: number }} [options] Options.
 * @returns {Promise<{ buffer: Buffer, level: LevelInfo, mime: string, width: number | null, height: number | null }>} Updated file.
 */
export async function setLevelThumbnail(input, selector, image, options = {}) {
  const label = options.label ?? 'level';
  const { json, compressed } = readLevelFile(input, label);
  const rounds = roundsOf(json);
  const levels = rounds.map(summarize);
  const level = resolveLevel(levels, selector);
  const prepared = await prepareThumbnail(image, options);
  const existing = rounds[level.index]['Compressed Thumbnail'];
  const indent =
    existing !== null &&
    typeof existing === 'object' &&
    !Array.isArray(existing) &&
    Array.isArray(existing.__binary__) &&
    typeof existing.__binary__[0] === 'string'
      ? /^\t*/.exec(existing.__binary__[0])?.[0] || undefined
      : undefined;
  const block = encodeThumbnailBlock(
    prepared.data,
    indent ?? (json.__class__ === 'CRoundSetUserMade' ? '\t\t\t\t' : '\t\t'),
  );

  rounds[level.index]['Compressed Thumbnail'] = block;

  return {
    buffer: jsonToRicochet(json, { compress: compressed }),
    level: summarize(rounds[level.index], level.index),
    mime: prepared.mime,
    width: prepared.width,
    height: prepared.height,
  };
}
