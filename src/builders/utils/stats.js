import { deflateSync, inflateSync } from 'node:zlib';

import { coerceTree } from './coerce.js';
import { parseReflexiveObjectText, stringifyReflexiveObjectText } from './reflexive.js';

/**
 * Codec for the `Stats.dat` player profile.
 *
 * The retail file is a tiny container around a zlib stream:
 *
 * ```
 * offset  size  meaning
 * 0       1     format version (always 1 in the retail data)
 * 1       4     compressed size, little-endian uint32
 * 5       4     uncompressed size, little-endian uint32
 * 9       n     zlib stream with the Reflexive object text
 * ```
 *
 * The decompressed payload is the same hierarchical `Key=Value` text used by
 * every other Reflexive document, so it is parsed with
 * {@link parseReflexiveObjectText} and coerced with {@link coerceTree}.
 *
 * @typedef {object} StatsFile
 * @property {number} version Container version (the retail game writes `1`).
 * @property {string} text Decoded Reflexive object text.
 */

/** Size of the fixed header that precedes the zlib stream. */
export const STATS_HEADER_SIZE = 9;

/** Version written by the retail game. */
export const STATS_VERSION = 1;

/**
 * @param {Buffer} buffer
 * @returns {boolean} `true` when `buffer` looks like a `Stats.dat` container.
 */
export function isStats(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length <= STATS_HEADER_SIZE) return false;

  const compressed = buffer.readUInt32LE(1);
  const uncompressed = buffer.readUInt32LE(5);

  // The two sizes are the only structural invariant we can rely on: the payload
  // itself is a zlib stream, which we validate by actually inflating it.
  return compressed > 0 && uncompressed > 0 && compressed <= buffer.length - STATS_HEADER_SIZE;
}

/**
 * Decodes a `Stats.dat` buffer into its container metadata and text.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {StatsFile}
 * @throws {TypeError} When `buffer` is not a Buffer.
 * @throws {Error} When the container is malformed or the stream is corrupt.
 */
export function decodeStats(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('decodeStats: "buffer" must be a Buffer.');
  }
  if (buffer.length <= STATS_HEADER_SIZE) {
    throw new Error('decodeStats: file is too small to be a Stats.dat container.');
  }

  const version = buffer.readUInt8(0);
  const compressed = buffer.readUInt32LE(1);
  const uncompressed = buffer.readUInt32LE(5);
  const body = buffer.subarray(STATS_HEADER_SIZE, STATS_HEADER_SIZE + compressed);

  let text;
  try {
    text = inflateSync(body).toString('latin1');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`decodeStats: could not inflate the zlib stream (${message}).`);
  }

  if (text.length !== uncompressed) {
    throw new Error(
      `decodeStats: expected ${uncompressed} bytes after inflating, got ${text.length}.`,
    );
  }

  return { version, text };
}

/**
 * Encodes Reflexive object text into a `Stats.dat` buffer.
 *
 * @param {string} text Reflexive object text (as produced by the stringifier).
 * @param {{ version?: number }} [options]
 * @returns {Buffer}
 * @throws {TypeError} When `text` is not a string.
 */
export function encodeStats(text, options = {}) {
  if (typeof text !== 'string') {
    throw new TypeError('encodeStats: "text" must be a string.');
  }

  const version = options.version ?? STATS_VERSION;
  const raw = Buffer.from(text, 'latin1');
  const body = deflateSync(raw);

  const header = Buffer.alloc(STATS_HEADER_SIZE);
  header.writeUInt8(version, 0);
  header.writeUInt32LE(body.length, 1);
  header.writeUInt32LE(raw.length, 5);

  return Buffer.concat([header, body]);
}

/**
 * Converts a `Stats.dat` buffer into the JSON tree used across the project.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {Record<string, unknown>} Coerced Reflexive tree.
 */
export function statsToJson(buffer) {
  const { text } = decodeStats(buffer);
  return /** @type {Record<string, unknown>} */ (coerceTree(parseReflexiveObjectText(text)));
}

/**
 * Converts a JSON tree back into a `Stats.dat` buffer.
 *
 * @param {Record<string, unknown>} json Coerced Reflexive tree.
 * @param {{ version?: number }} [options]
 * @returns {Buffer}
 * @throws {TypeError} When `json` is not a plain object.
 */
export function jsonToStats(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToStats: expected a JSON object.');
  }

  const text = stringifyReflexiveObjectText(
    /** @type {import('./reflexive.js').ReflexiveNode} */ (json),
  );

  return encodeStats(text, options);
}
