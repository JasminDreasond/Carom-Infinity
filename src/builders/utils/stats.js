import {
  CONTAINER_HEADER_SIZE,
  CONTAINER_VERSION,
  decodeReflexiveContainer,
  encodeReflexiveContainer,
  isReflexiveContainer,
} from '#builders/utils/reflexive-container.js';
import { decodeDocument, encodeDocument } from '#builders/utils/document.js';

/**
 * Codec for the `Stats.dat` player profile.
 *
 * The retail file uses the shared Reflexive container (a 9-byte header followed
 * by a zlib stream, see {@link ./reflexive-container.js}) around the same
 * hierarchical `Key=Value` text used by every other Reflexive document.
 *
 * Both directions are validated against the `stats` kind of
 * `src/types/schema.js` through {@link decodeDocument} / {@link encodeDocument}.
 *
 * @typedef {import('#builders/utils/reflexive-container.js').ReflexiveContainer} StatsFile
 */

/**
 * Checks whether a buffer looks like a `Stats.dat` container.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {boolean} `true` when `buffer` looks like a `Stats.dat` container.
 */
export function isStats(buffer) {
  return isReflexiveContainer(buffer);
}

/**
 * Decodes a `Stats.dat` buffer into its container metadata and text.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {StatsFile} The container version and decoded text.
 * @throws {TypeError} When `buffer` is not a Buffer.
 * @throws {Error} When the container is malformed or the stream is corrupt.
 */
export function decodeStats(buffer) {
  return decodeReflexiveContainer(buffer, 'Stats.dat');
}

/**
 * Encodes Reflexive object text into a `Stats.dat` buffer.
 *
 * @param {string} text Reflexive object text (as produced by the stringifier).
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded `Stats.dat` buffer.
 * @throws {TypeError} When `text` is not a string.
 */
export function encodeStats(text, options = {}) {
  return encodeReflexiveContainer(text, options);
}

/**
 * Converts a `Stats.dat` buffer into the JSON tree used across the project.
 *
 * The document is validated against the `stats` kind before it is returned.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {{ coerce?: boolean }} [options] Set `coerce: false` to keep every leaf
 *   as the original string (lossless round-trip, used by the `stats` CLI).
 * @returns {Stats} Parsed Reflexive tree.
 * @throws {import('#builders/utils/schema.js').SchemaError} When the file is not a valid profile.
 */
export function statsToJson(buffer, options = {}) {
  const { text } = decodeStats(buffer);

  return /** @type {Stats} */ (
    decodeDocument('stats', text, { coerce: options.coerce, label: 'Stats.dat' })
  );
}

/**
 * Converts a JSON tree back into a `Stats.dat` buffer.
 *
 * The document is validated against the `stats` kind before anything is
 * written, so an invalid profile is never encoded.
 *
 * @param {Stats} json Coerced Reflexive tree.
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded `Stats.dat` buffer.
 * @throws {TypeError} When `json` is not a plain object.
 * @throws {import('#builders/utils/schema.js').SchemaError} When `json` is not a valid profile.
 */
export function jsonToStats(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToStats: expected a JSON object.');
  }

  return encodeStats(encodeDocument('stats', json, { label: 'Stats.dat' }), options);
}

// Re-exported so a caller that only knows about the container does not have to
// reach for `./reflexive-container.js` directly.
export { CONTAINER_HEADER_SIZE, CONTAINER_VERSION };
