import { deflateSync, inflateSync } from 'node:zlib';

/**
 * Codec for Reflexive's compressed text container.
 *
 * Several retail files (`Stats.dat`, `*.RicochetI`, `*.Ricochet`, `*.RicochetLW`, `.Sequence`, ...)
 * share the exact same envelope: a 9-byte header followed by a zlib stream that
 * inflates to the hierarchical `Key=Value` text used across the game.
 *
 * ```
 * offset  size  meaning
 * 0       1     format version (always 1 in the retail data)
 * 1       4     compressed size, little-endian uint32
 * 5       4     uncompressed size, little-endian uint32
 * 9       n     zlib stream with the Reflexive object text
 * ```
 *
 * A file may hold **more than one** of these records back to back. That is how
 * the game stores a `.Sequence`: the first record is the `CSequence` document
 * and the records that follow hold the frame pixel data. Always go through
 * {@link splitReflexiveContainers} when the whole file has to survive a
 * round-trip — {@link decodeReflexiveContainer} only understands the first
 * record and would drop the rest.
 *
 * @typedef {object} ReflexiveContainer Decoded first container of a buffer.
 * @property {number} version Container version (the retail game writes `1`).
 * @property {string} text Decoded Reflexive object text (latin1).
 *
 * @typedef {object} ReflexiveSegment One container record inside a buffer.
 * @property {number} version Container version (the retail game writes `1`).
 * @property {Buffer} body Compressed payload (the zlib stream, header excluded).
 * @property {number} size Uncompressed size, as recorded in the header.
 * @property {Buffer} raw The whole record (header included), ready to be written back.
 * @property {Buffer} tail Everything that follows the record, verbatim.
 */

/** Size of the fixed header that precedes the zlib stream. */
export const CONTAINER_HEADER_SIZE = 9;

/** Version written by the retail game. */
export const CONTAINER_VERSION = 1;

/**
 * Detects whether a buffer starts with a compressed container.
 *
 * @param {Buffer} buffer Raw file contents.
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
 * Reads the container that starts at `offset`.
 *
 * A `.Sequence` is **not** a single container: the `CSequence` document is
 * followed by the frame payloads (the actual pixels), all concatenated back to
 * back. Only the first container is text, so callers that must write the file
 * back have to keep the rest of the buffer around verbatim — see
 * {@link ReflexiveSegment.tail}.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {number} [offset] Byte the container starts at.
 * @param {string} [label] Name used in error messages.
 * @returns {ReflexiveSegment} The container record and the bytes that follow it.
 * @throws {TypeError} When `buffer` is not a Buffer.
 * @throws {Error} When there is no complete container at `offset`.
 */
export function readReflexiveContainer(buffer, offset = 0, label = 'file') {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('readReflexiveContainer: "buffer" must be a Buffer.');
  }

  if (offset + CONTAINER_HEADER_SIZE > buffer.length) {
    throw new Error(`readReflexiveContainer: ${label} has a truncated header at byte ${offset}.`);
  }

  const version = buffer.readUInt8(offset);
  const compressed = buffer.readUInt32LE(offset + 1);
  const size = buffer.readUInt32LE(offset + 5);
  const start = offset + CONTAINER_HEADER_SIZE;
  const end = start + compressed;

  if (compressed === 0 || end > buffer.length) {
    throw new Error(`readReflexiveContainer: ${label} has a corrupt container at byte ${offset}.`);
  }

  return {
    version,
    body: buffer.subarray(start, end),
    size,
    raw: buffer.subarray(offset, end),
    tail: buffer.subarray(end),
  };
}

/**
 * Inflates a single container payload.
 *
 * @param {ReflexiveSegment} segment Segment returned by {@link splitReflexiveContainers}.
 * @param {string} [label] Name used in error messages.
 * @returns {string} The decoded Reflexive object text (latin1).
 * @throws {Error} When the stream is corrupt or the size does not match the header.
 */
export function inflateReflexiveSegment(segment, label = 'file') {
  let text;
  try {
    text = inflateSync(segment.body).toString('latin1');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`decodeReflexiveContainer: could not inflate ${label} (${message}).`);
  }

  if (text.length !== segment.size) {
    throw new Error(
      `decodeReflexiveContainer: expected ${segment.size} bytes after inflating ${label}, got ${text.length}.`,
    );
  }

  return text;
}

/**
 * Decodes the **first** container of a buffer.
 *
 * Use this only when the buffer is known to hold a single container (a level
 * file, `Stats.dat`, ...). Files that may hold several records — every
 * `.Sequence` — must go through {@link readReflexiveContainer}, which also
 * returns the bytes that follow the document.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {string} [label] Name used in error messages.
 * @returns {ReflexiveContainer} The version and decoded text of the first container.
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

  const segment = readReflexiveContainer(buffer, 0, label);

  return { version: segment.version, text: inflateReflexiveSegment(segment, label) };
}

/**
 * Encodes Reflexive object text into a compressed container.
 *
 * @param {string} text Reflexive object text (as produced by the stringifier).
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded container, header included.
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
