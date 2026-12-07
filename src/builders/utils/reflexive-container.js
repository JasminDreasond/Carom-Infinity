import { deflateSync, inflateSync } from 'node:zlib';

/**
 * Codec for Reflexive's compressed text container.
 *
 * Several retail files (`Stats.dat`, `*.RicochetI`, `*.Ricochet`, `*.RicochetLW`, ...) share the
 * exact same envelope: a 9-byte header followed by a zlib stream that inflates
 * to the hierarchical `Key=Value` text used across the game.
 *
 * ```
 * offset  size  meaning
 * 0       1     format version (always 1 in the retail data)
 * 1       4     compressed size, little-endian uint32
 * 5       4     uncompressed size, little-endian uint32
 * 9       n     zlib stream with the Reflexive object text
 * ```
 *
 * @typedef {object} ReflexiveContainer
 * @property {number} version Container version (the retail game writes `1`).
 * @property {string} text Decoded Reflexive object text (latin1).
 */

/** Size of the fixed header that precedes the zlib stream. */
export const CONTAINER_HEADER_SIZE = 9;

/** Version written by the retail game. */
export const CONTAINER_VERSION = 1;

/**
 * @param {Buffer} buffer
 * @returns {boolean} `true` when `buffer` looks like a compressed container.
 */
export function isReflexiveContainer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length <= CONTAINER_HEADER_SIZE) return false;

  const compressed = buffer.readUInt32LE(1);
  const uncompressed = buffer.readUInt32LE(5);

  // The two sizes are the only structural invariant we can rely on: the payload
  // itself is a zlib stream, which we validate by actually inflating it.
  return compressed > 0 && uncompressed > 0 && compressed <= buffer.length - CONTAINER_HEADER_SIZE;
}

/**
 * Decodes a compressed container into its version and text.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {string} [label] Name used in error messages.
 * @returns {ReflexiveContainer}
 * @throws {TypeError} When `buffer` is not a Buffer.
 * @throws {Error} When the container is malformed or the stream is corrupt.
 */
export function decodeReflexiveContainer(buffer, label = 'file') {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('decodeReflexiveContainer: "buffer" must be a Buffer.');
  }
  if (buffer.length <= CONTAINER_HEADER_SIZE) {
    throw new Error(`decodeReflexiveContainer: ${label} is too small to be a container.`);
  }

  const version = buffer.readUInt8(0);
  const compressed = buffer.readUInt32LE(1);
  const uncompressed = buffer.readUInt32LE(5);
  const body = buffer.subarray(CONTAINER_HEADER_SIZE, CONTAINER_HEADER_SIZE + compressed);

  let text;
  try {
    text = inflateSync(body).toString('latin1');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`decodeReflexiveContainer: could not inflate ${label} (${message}).`);
  }

  if (text.length !== uncompressed) {
    throw new Error(
      `decodeReflexiveContainer: expected ${uncompressed} bytes after inflating ${label}, got ${text.length}.`,
    );
  }

  return { version, text };
}

/**
 * Encodes Reflexive object text into a compressed container.
 *
 * @param {string} text Reflexive object text (as produced by the stringifier).
 * @param {{ version?: number }} [options]
 * @returns {Buffer}
 * @throws {TypeError} When `text` is not a string.
 */
export function encodeReflexiveContainer(text, options = {}) {
  if (typeof text !== 'string') {
    throw new TypeError('encodeReflexiveContainer: "text" must be a string.');
  }

  const version = options.version ?? CONTAINER_VERSION;
  const raw = Buffer.from(text, 'latin1');
  const body = deflateSync(raw);

  const header = Buffer.alloc(CONTAINER_HEADER_SIZE);
  header.writeUInt8(version, 0);
  header.writeUInt32LE(body.length, 1);
  header.writeUInt32LE(raw.length, 5);

  return Buffer.concat([header, body]);
}
