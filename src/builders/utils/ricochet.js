import {
  decodeReflexiveContainer,
  encodeReflexiveContainer,
  isReflexiveContainer,
} from '#builders/utils/reflexive-container.js';
import { decodeDocument, encodeDocument } from '#builders/utils/document.js';
import { levelKindOf } from '#builders/utils/schema.js';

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
 * Both directions are validated against `src/types/` through
 * {@link decodeDocument} / {@link encodeDocument}: a level that does not match
 * its schema never reaches a builder, and an invalid one is never written back.
 *
 * @typedef {object} RicochetFile
 * @property {string} text Decoded Reflexive object text.
 * @property {boolean} compressed Whether the source was a compressed container.
 */

/**
 * Picks the schema a level tree must satisfy.
 *
 * A `.RicochetI` / `.RicochetLW` file is a `CRoundSetUserMade` pack, a bare
 * `.Ricochet` file is a single `CBrickLayout` round, and a `.Quest.txt` is a
 * `CQuest`. The root class is the only thing that tells them apart, so it is
 * also what picks the validator.
 *
 * @param {Record<string, any>} json Parsed tree.
 * @returns {'levelPack' | 'levelRound' | 'quest'} The kind of `json`.
 */
function kindOf(json) {
  const kind = levelKindOf(json);
  return kind === 'levelRound' || kind === 'quest' ? kind : 'levelPack';
}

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
 * @param {{ compress?: boolean, version?: number }} [options] Encoding options.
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
 * Converts a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer into the JSON
 * tree used across the project.
 *
 * The document is validated against `LevelPack` / `BrickLayout` (see
 * `src/types/level.d.ts`) before it is returned.
 *
 * @param {Buffer} buffer Raw file contents.
 * @param {string} [label] Name used in error messages.
 * @param {{ coerce?: boolean }} [options] Set `coerce: false` to keep every leaf
 *   as the original string (lossless round-trip, used by the `ricochet` CLI).
 * @returns {Record<string, any>} Parsed Reflexive tree.
 * @throws {import('#builders/utils/schema.js').SchemaError} When the file is not a valid level.
 */
export function ricochetToJson(buffer, label = 'level', options = {}) {
  const { text } = decodeRicochet(buffer, label);

  return decodeDocument(kindOf, text, { coerce: options.coerce, label });
}

/**
 * Converts a JSON tree back into a `.RicochetI` / `.Ricochet` / `.RicochetLW` buffer.
 *
 * The document is validated against its schema before anything is written, so an
 * invalid level is never encoded.
 *
 * @param {Record<string, any>} json Coerced Reflexive tree.
 * @param {{ compress?: boolean, version?: number }} [options] Encoding options.
 * @returns {Buffer} The encoded level file.
 * @throws {TypeError} When `json` is not a plain object.
 * @throws {import('#builders/utils/schema.js').SchemaError} When `json` is not a valid level.
 */
export function jsonToRicochet(json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('jsonToRicochet: expected a JSON object.');
  }

  return encodeRicochet(encodeDocument(kindOf, json, { label: 'level' }), options);
}
