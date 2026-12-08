import { extname } from 'node:path';

import { isReflexiveContainer, decodeReflexiveContainer } from '../utils/reflexive-container.js';
import { parseReflexiveObjectText, stringifyReflexiveObjectText } from '../utils/reflexive.js';
import { encodeRicochet } from '../utils/ricochet.js';

/**
 * Editable conversion layer for `.red` mods.
 *
 * A `.red` archive is a plain ZIP, but the files inside are a mix of opaque
 * binaries (PNG, OGG, ...) and Reflexive's own text format. `--editable` only
 * touches the latter: every Reflexive document is written as JSON so it can be
 * edited by hand, and every other entry is copied verbatim.
 *
 * The original name is preserved by appending `.json` to it, so the archive
 * entry `Levels/Intro.Sequence` becomes `Levels/Intro.Sequence.json`. Packing
 * strips the suffix again, which means the extension is all the information
 * `pack --editable` needs to rebuild the entry — there is no side-car manifest.
 *
 * @module mods/convert
 */

/** Suffix appended to every Reflexive document written by `extract --editable`. */
export const EDITABLE_EXTENSION = '.json';

/**
 * Extensions whose Reflexive documents are stored inside a compressed
 * container (the 9-byte header + zlib stream described in
 * {@link ../utils/reflexive-container.js}).
 *
 * The retail data is unambiguous: all 503 `.Sequence` entries are compressed
 * containers and all 119 remaining documents are plain text, so the extension
 * is enough to pick the envelope back up without a manifest. Anything that is
 * not listed here is written back as plain text.
 *
 * @type {readonly string[]}
 */
export const COMPRESSED_EXTENSIONS = Object.freeze(['.sequence']);

/**
 * @param {Buffer} buffer
 * @returns {boolean} `true` when `buffer` is a plain-text Reflexive document.
 */
function looksLikeReflexiveText(buffer) {
  if (buffer.length === 0) return false;

  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let printable = 0;

  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127) || byte >= 160) {
      printable += 1;
    }
  }

  if (printable / sample.length < 0.95) return false;

  const lines = buffer
    .toString('latin1')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');

  if (lines.length < 3) return false;
  if (lines[1] !== '{') return false;

  return /^[A-Za-z_][\w .-]*$/.test(lines[0]);
}

/**
 * Decodes a Reflexive document, compressed or not.
 *
 * @param {Buffer} buffer
 * @returns {{ text: string; compressed: boolean; version: number | undefined } | null}
 *   `null` when the buffer is not a Reflexive document.
 */
export function decodeReflexiveBuffer(buffer) {
  if (isReflexiveContainer(buffer)) {
    try {
      const { text, version } = decodeReflexiveContainer(buffer, 'mod entry');
      return { text, compressed: true, version };
    } catch {
      return null;
    }
  }

  if (!looksLikeReflexiveText(buffer)) return null;

  const text = buffer.toString('latin1');
  const tree = parseReflexiveObjectText(text);

  if (tree === null || typeof tree !== 'object' || Object.keys(tree).length === 0) return null;

  return { text, compressed: false, version: undefined };
}

/**
 * @param {Buffer} buffer
 * @returns {boolean} `true` when `buffer` is a Reflexive document.
 */
export function isReflexiveBuffer(buffer) {
  return decodeReflexiveBuffer(buffer) !== null;
}

/**
 * @param {string} name Entry name inside the archive (forward slashes).
 * @returns {boolean} `true` when the entry is stored as a compressed container.
 */
export function isCompressedName(name) {
  return COMPRESSED_EXTENSIONS.includes(extname(name).toLowerCase());
}

/**
 * @param {string} name Path of a file written by `extract --editable`.
 * @returns {boolean} `true` when `name` holds a JSON-encoded Reflexive document.
 */
export function isEditableName(name) {
  return name.toLowerCase().endsWith(EDITABLE_EXTENSION);
}

/**
 * @param {string} text
 * @returns {string} The run of whitespace that terminates `text`.
 */
function trailingWhitespace(text) {
  return /\s*$/.exec(text)?.[0] ?? '';
}

/**
 * Converts an archive entry into its editable representation.
 *
 * The conversion is only kept when it is provably lossless: the document is
 * re-serialised and compared with the source, and anything that does not match
 * (the shared parser drops whitespace-only lines, for example) is copied
 * verbatim instead. That keeps `extract --editable` safe for every archive,
 * even the ones the parser cannot represent yet.
 *
 * The whitespace that terminated the original document is appended to the JSON
 * file, where it is insignificant to {@link JSON.parse} but lets
 * {@link fromEditable} rebuild the exact same bytes.
 *
 * @param {Buffer} buffer Raw entry contents.
 * @param {string} name Entry name inside the archive (forward slashes).
 * @returns {{ path: string; data: Buffer } | null} The file to write, or `null`
 *   when `buffer` is not a Reflexive document and must be copied verbatim.
 */
export function toEditable(buffer, name) {
  const document = decodeReflexiveBuffer(buffer);
  if (document === null) return null;

  const tree = parseReflexiveObjectText(document.text);
  const data = Buffer.from(
    `${JSON.stringify(tree, null, 2)}${trailingWhitespace(document.text)}`,
    'utf8',
  );
  const path = `${name}${EDITABLE_EXTENSION}`;

  return renderEditable(data, path).text === document.text ? { path, data } : null;
}

/**
 * Rebuilds the Reflexive document held by an editable file.
 *
 * The archive name is recovered by dropping the {@link EDITABLE_EXTENSION}
 * suffix, and the envelope (compressed container or plain text) comes from the
 * extension that is left over — see {@link isCompressedName}.
 *
 * @param {Buffer} buffer Contents of the file on disk.
 * @param {string} path Path of the file, relative to the extraction root.
 * @returns {{ name: string; text: string }} The entry name and its document.
 * @throws {Error} When `path` is not an editable file or holds invalid JSON.
 */
function renderEditable(buffer, path) {
  if (!isEditableName(path)) {
    throw new Error(`${path} is not a ${EDITABLE_EXTENSION} file.`);
  }

  const name = path.slice(0, -EDITABLE_EXTENSION.length);

  /** @type {unknown} */
  let tree;
  try {
    tree = JSON.parse(buffer.toString('utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${path} is not valid JSON (${message}).`);
  }

  if (tree === null || typeof tree !== 'object' || Array.isArray(tree)) {
    throw new Error(`${path} must hold a JSON object.`);
  }

  return {
    name,
    text: stringifyReflexiveObjectText(
      /** @type {import('../utils/reflexive.js').ReflexiveNode} */ (tree),
    ),
  };
}

/**
 * Rebuilds the bytes the game expects from an editable file.
 *
 * @param {Buffer} buffer Contents of the file on disk.
 * @param {string} path Path of the file, relative to the extraction root.
 * @returns {{ name: string; data: Buffer }} The archive entry to write.
 * @throws {Error} When `path` is not an editable file or holds invalid JSON.
 */
export function fromEditable(buffer, path) {
  const { name, text } = renderEditable(buffer, path);

  return {
    name,
    data: encodeRicochet(text, { compress: isCompressedName(name) }),
  };
}
