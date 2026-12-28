import {
  CONTAINER_HEADER_SIZE,
  CONTAINER_VERSION,
  decodeReflexiveContainer,
  encodeReflexiveContainer,
  isReflexiveContainer,
} from '#builders/utils/reflexive-container.js';
import { decodeDocument, encodeDocument } from '#builders/utils/document.js';

/**
 * Codec for the `Levelsets.dat` level set cache.
 *
 * The retail file uses the shared Reflexive container (a 9-byte header followed
 * by a zlib stream, see {@link ./reflexive-container.js}) around the same
 * hierarchical `Key=Value` text used by every other Reflexive document.
 *
 * Both directions are validated against the `levelsets` kind of
 * `src/builders/utils/schema.js` through {@link decodeDocument} /
 * {@link encodeDocument}.
 *
 * @typedef {import('#builders/utils/reflexive-container.js').ReflexiveContainer} LevelsetsFile
 */

/**
 * Checks whether a buffer looks like a `Levelsets.dat` container.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {boolean} `true` when `buffer` looks like a `Levelsets.dat` container.
 */
export function isLevelsets(buffer) {
  return isReflexiveContainer(buffer);
}

/**
 * Decodes a `Levelsets.dat` buffer into its container metadata and text.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {LevelsetsFile} The container version and decoded text.
 * @throws {TypeError} When `buffer` is not a Buffer.
 * @throws {Error} When the container is malformed or the stream is corrupt.
 */
export function decodeLevelsets(buffer) {
  return decodeReflexiveContainer(buffer, 'Levelsets.dat');
}

/**
 * Encodes Reflexive object text into a `Levelsets.dat` buffer.
 *
 * @param {string} text Reflexive object text (as produced by the stringifier).
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded `Levelsets.dat` buffer.
 * @throws {TypeError} When `text` is not a string.
 */
export function encodeLevelsets(text, options = {}) {
  return encodeReflexiveContainer(text, options);
}

/**
 * Converts a `Levelsets.dat` buffer into the JSON tree used across the project.
 *
 * The document is validated against the `levelsets` kind before it is returned.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {{ coerce?: boolean }} [options] Set `coerce: false` to keep every leaf
 *   as the original string (lossless round-trip, used by the `levelsets` CLI).
 * @returns {Levelsets} Parsed Reflexive tree.
 * @throws {import('#builders/utils/schema.js').SchemaError} When the file is not a valid cache.
 */
export function levelsetsToJson(buffer, options = {}) {
  const { text } = decodeLevelsets(buffer);

  return /** @type {Levelsets} */ (
    decodeDocument('levelsets', text, { coerce: options.coerce, label: 'Levelsets.dat' })
  );
}

/**
 * Converts a JSON tree back into a `Levelsets.dat` buffer.
 *
 * The document is validated against the `levelsets` kind before anything is
 * written, so an invalid cache is never encoded.
 *
 * @param {Levelsets} json Coerced Reflexive tree.
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded `Levelsets.dat` buffer.
 * @throws {TypeError} When `json` is not a plain object.
 * @throws {import('#builders/utils/schema.js').SchemaError} When `json` is not a valid cache.
 */
export function jsonToLevelsets(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToLevelsets: expected a JSON object.');
  }

  return encodeLevelsets(encodeDocument('levelsets', json, { label: 'Levelsets.dat' }), options);
}

// Re-exported so a caller that only knows about the container does not have to
// reach for `./reflexive-container.js` directly.
export { CONTAINER_HEADER_SIZE, CONTAINER_VERSION };
