import { coerceTree } from './coerce.js';
import {
  decodeReflexiveContainer,
  encodeReflexiveContainer,
  isReflexiveContainer,
} from './reflexive-container.js';
import { parseReflexiveObjectText, stringifyReflexiveObjectText } from './reflexive.js';

/**
 * Codec for the `*.RicochetI` / `*.Ricochet` / `*.RicochetLW` level files.
 *
 * These files come in two shapes:
 *
 * - **compressed** — the same 9-byte header + zlib container used by
 *   `Stats.dat` (see {@link ./reflexive-container.js});
 * - **plain text** — the raw hierarchical `Key=Value` document.
 *
 * Both are decoded transparently. Encoding defaults to the compressed form the
 * retail game ships, but can emit plain text when `{ compress: false }` is
 * passed (handy for diffing or hand-editing).
 *
 * @typedef {object} RicochetFile
 * @property {string} text Decoded Reflexive object text.
 * @property {boolean} compressed Whether the source was a compressed container.
 */

/**
 * Checks whether a buffer is a compressed container.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {boolean} `true` when `buffer` is a compressed container.
 */
export function isCompressedRicochet(buffer) {
  return isReflexiveContainer(buffer);
}

/**
 * Decodes a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer, compressed or not.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {string} [label] Name used in error messages.
 * @returns {RicochetFile} The decoded text and whether it was compressed.
 * @throws {TypeError} When `buffer` is not a Buffer.
 */
export function decodeRicochet(buffer, label = 'file') {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('decodeRicochet: "buffer" must be a Buffer.');
  }

  if (isCompressedRicochet(buffer)) {
    const { text } = decodeReflexiveContainer(buffer, label);
    return { text, compressed: true };
  }

  return { text: buffer.toString('latin1'), compressed: false };
}

/**
 * Encodes Reflexive object text into a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer.
 *
 * @param {string} text Reflexive object text.
 * @param {{ compress?: boolean; version?: number }} [options] Encoding options.
 * @returns {Buffer} The encoded level file.
 * @throws {TypeError} When `text` is not a string.
 */
export function encodeRicochet(text, options = {}) {
  if (typeof text !== 'string') {
    throw new TypeError('encodeRicochet: "text" must be a string.');
  }

  if (options.compress === false) return Buffer.from(text, 'latin1');
  return encodeReflexiveContainer(text, { version: options.version });
}

/**
 * Converts a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer into the JSON tree used across
 * the project.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {string} [label] Name used in error messages.
 * @param {{ coerce?: boolean }} [options] Set `coerce: false` to keep every leaf
 *   as the original string (lossless round-trip, used by the `ricochet` CLI).
 * @returns {Record<string, unknown>} Parsed Reflexive tree.
 */
export function ricochetToJson(buffer, label, options = {}) {
  const { text } = decodeRicochet(buffer, label);
  const tree = parseReflexiveObjectText(text);
  return options.coerce === false ? tree : coerceTree(tree);
}

/**
 * Converts a JSON tree back into a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer.
 *
 * @param {Record<string, unknown>} json Coerced Reflexive tree.
 * @param {{ compress?: boolean; version?: number }} [options] Encoding options.
 * @returns {Buffer} The encoded level file.
 * @throws {TypeError} When `json` is not a plain object.
 */
export function jsonToRicochet(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToRicochet: expected a JSON object.');
  }

  /**
   * The tree, typed as a Reflexive node.
   *
   * @type {import('./reflexive.js').ReflexiveNode}
   */
  const node = /** @type {any} */ (json);
  const text = stringifyReflexiveObjectText(node);

  return encodeRicochet(text, options);
}
