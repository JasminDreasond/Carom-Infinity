import { coerceTree } from './coerce.js';
import {
  CONTAINER_HEADER_SIZE,
  CONTAINER_VERSION,
  decodeReflexiveContainer,
  encodeReflexiveContainer,
  isReflexiveContainer,
} from './reflexive-container.js';
import { parseReflexiveObjectText, stringifyReflexiveObjectText } from './reflexive.js';

/**
 * Codec for the `Stats.dat` player profile.
 *
 * The retail file uses the shared Reflexive container (a 9-byte header followed
 * by a zlib stream, see {@link ./reflexive-container.js}) around the same
 * hierarchical `Key=Value` text used by every other Reflexive document.
 *
 * @typedef {import('./reflexive-container.js').ReflexiveContainer} StatsFile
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
 * @param {Buffer} buffer Raw file contents.
 * @param {{ coerce?: boolean }} [options] Set `coerce: false` to keep every leaf
 *   as the original string (lossless round-trip, used by the `stats` CLI).
 * @returns {Record<string, unknown>} Parsed Reflexive tree.
 */
export function statsToJson(buffer, options = {}) {
  const { text } = decodeStats(buffer);
  const tree = parseReflexiveObjectText(text);
  return options.coerce === false ? tree : coerceTree(tree);
}

/**
 * Converts a JSON tree back into a `Stats.dat` buffer.
 *
 * @param {Record<string, unknown>} json Coerced Reflexive tree.
 * @param {{ version?: number }} [options] Container options (version override).
 * @returns {Buffer} The encoded `Stats.dat` buffer.
 * @throws {TypeError} When `json` is not a plain object.
 */
export function jsonToStats(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToStats: expected a JSON object.');
  }

  /**
   * The tree, typed as a Reflexive node.
   *
   * @type {import('./reflexive.js').ReflexiveNode}
   */
  const node = /** @type {any} */ (json);
  const text = stringifyReflexiveObjectText(node);

  return encodeStats(text, options);
}
