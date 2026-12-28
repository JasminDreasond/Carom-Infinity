import { coerceTree } from '#builders/utils/coerce.js';
import {
  parseReflexiveObjectText,
  stringifyReflexiveObjectText,
} from '#builders/utils/reflexive.js';
import { assertDocument } from '#builders/utils/schema.js';

/**
 * The single gateway between the game files and the rest of the project.
 *
 * Every decode and every encode goes through here, and every one of them is
 * validated against `src/types/` (through {@link assertDocument}) before the
 * caller sees the result. A builder that reached for
 * `parseReflexiveObjectText()` directly would skip the check, which is why
 * `test/schema.mjs` fails when one does.
 *
 * ```js
 * const pack = decodeDocument('levelPack', text, { label: 'Choices.RicochetI' });
 * const quest = decodeDocument(levelKindOf, text, { label: 'Episode 2.Quest.txt' });
 * ```
 *
 * @module utils/document
 */

/**
 * Picks the kind of a document from its parsed tree.
 *
 * @callback KindResolver
 * @param {ReflexiveObject} tree Parsed document.
 * @returns {string} One of the `DOCUMENT_KINDS` keys.
 */

/**
 * Decodes a Reflexive document and validates it.
 *
 * @param {string | KindResolver} kind Kind of document, or a function that
 *   derives it from the parsed tree (which avoids parsing the text twice).
 * @param {string} text Decoded Reflexive object text.
 * @param {{ coerce?: boolean, label?: string }} [options]
 *   `coerce: false` keeps every leaf as the original string (lossless
 *   round-trip); `label` names the document in the error message.
 * @returns {ReflexiveObject} The parsed tree.
 * @throws {import('#builders/utils/schema.js').SchemaError} When the document is not a valid `kind`.
 * @throws {TypeError} When `kind` is unknown.
 */
export function decodeDocument(kind, text, options = {}) {
  const tree = parseReflexiveObjectText(text);
  const json = options.coerce === false ? tree : coerceTree(tree);

  assertDocument(
    typeof kind === 'function' ? kind(/** @type {ReflexiveObject} */ (json)) : kind,
    json,
    { label: options.label },
  );

  return /** @type {ReflexiveObject} */ (json);
}

/**
 * Decodes a Reflexive document, or reports that the text is not one.
 *
 * Unlike {@link decodeDocument}, an unknown document is not an error: this is
 * the entry point for the code that has to *discover* what a file is (the
 * `.red` converter, which walks a folder of mixed content).
 *
 * @param {string} text Decoded Reflexive object text.
 * @returns {ReflexiveObject | null} The parsed tree, or `null` when `text`
 *   is not a Reflexive document.
 */
export function tryDecodeDocument(text) {
  /** @type {ReflexiveObject} */
  let tree;

  try {
    tree = parseReflexiveObjectText(text);
  } catch {
    return null;
  }

  if (tree === null || typeof tree !== 'object' || Array.isArray(tree)) return null;
  if (Object.keys(tree).length === 0) return null;

  return tree;
}

/**
 * Validates a document and serialises it.
 *
 * @param {string | KindResolver} kind Kind of document, or a function that
 *   derives it from the tree.
 * @param {ReflexiveObject} json Tree to encode.
 * @param {{ label?: string }} [options] `label` names the document in the error message.
 * @returns {string} The Reflexive object text, terminated by a newline.
 * @throws {import('#builders/utils/schema.js').SchemaError} When `json` is not a valid `kind`.
 * @throws {TypeError} When `kind` is unknown or `json` is not an object.
 */
export function encodeDocument(kind, json, options = {}) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new TypeError('encodeDocument: "json" must be an object.');
  }

  assertDocument(
    typeof kind === 'function' ? kind(/** @type {ReflexiveObject} */ (json)) : kind,
    json,
    { label: options.label },
  );

  return stringifyReflexiveObjectText(/** @type {ReflexiveObject} */ (json));
}
