import { extname } from 'node:path';

import {
  isReflexiveContainer,
  inflateReflexiveSegment,
  readReflexiveContainer,
} from '../utils/reflexive-container.js';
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
 * Key that holds the bytes that follow the document, as a base64 string.
 *
 * A `.Sequence` is **not** a single container: the `CSequence` document is
 * followed by the frame payloads (the actual pixels), all concatenated back to
 * back. Only the first container is text, so the JSON tree cannot represent the
 * rest; it is carried verbatim in this reserved key and appended again by
 * {@link fromEditable}. A document that is a single container never gets the
 * key.
 */
export const TAIL_KEY = '__tail__';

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
 * Checks whether a buffer looks like plain-text Reflexive document.
 *
 * @param {Buffer} buffer Raw entry contents.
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
 * Splits a compressed entry into its document and the bytes that follow it.
 *
 * The first container is the Reflexive document. Everything after it is opaque
 * frame data that the game appends to the same file, so it is returned as-is
 * instead of being parsed.
 *
 * @param {Buffer} buffer Raw entry contents.
 * @returns {{ text: string; version: number; tail: Buffer } | null} The decoded parts, if any.
 */
function decodeContainer(buffer) {
  try {
    const segment = readReflexiveContainer(buffer, 0, 'mod entry');
    const text = inflateReflexiveSegment(segment, 'mod entry');

    return { text, version: segment.version, tail: segment.tail };
  } catch {
    return null;
  }
}

/**
 * Decodes a Reflexive document, compressed or not.
 *
 * A compressed entry may hold more than one container (a `.Sequence` is the
 * `CSequence` document followed by the frame payloads). Only the first one is
 * text; the rest is returned untouched in `tail` so {@link toEditable} can
 * preserve it.
 *
 * @param {Buffer} buffer Raw entry contents.
 * @returns {{
 *   text: string;
 *   compressed: boolean;
 *   version: number | undefined;
 *   tail: Buffer;
 * } | null} `null` when the buffer is not a Reflexive document.
 */
export function decodeReflexiveBuffer(buffer) {
  if (isReflexiveContainer(buffer)) {
    const document = decodeContainer(buffer);
    if (document === null) return null;

    return {
      text: document.text,
      compressed: true,
      version: document.version,
      tail: document.tail,
    };
  }

  if (!looksLikeReflexiveText(buffer)) return null;

  const text = buffer.toString('latin1');
  const tree = parseReflexiveObjectText(text);

  if (tree === null || typeof tree !== 'object' || Object.keys(tree).length === 0) return null;

  return { text, compressed: false, version: undefined, tail: Buffer.alloc(0) };
}

/**
 * Checks whether a buffer holds a Reflexive document.
 *
 * @param {Buffer} buffer Raw entry contents.
 * @returns {boolean} `true` when `buffer` is a Reflexive document.
 */
export function isReflexiveBuffer(buffer) {
  return decodeReflexiveBuffer(buffer) !== null;
}

/**
 * Checks whether an entry is stored as a compressed container.
 *
 * @param {string} name Entry name inside the archive (forward slashes).
 * @returns {boolean} `true` when the entry is stored as a compressed container.
 */
export function isCompressedName(name) {
  return COMPRESSED_EXTENSIONS.includes(extname(name).toLowerCase());
}

/**
 * Checks whether a path is an editable JSON document.
 *
 * @param {string} name Path of a file written by `extract --editable`.
 * @returns {boolean} `true` when `name` holds a JSON-encoded Reflexive document.
 */
export function isEditableName(name) {
  return name.toLowerCase().endsWith(EDITABLE_EXTENSION);
}

/**
 * Returns the whitespace that terminates a document.
 *
 * @param {string} text Document text.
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
 * {@link fromEditable} rebuild the exact same bytes. The bytes that follow the
 * document (the frame payloads of a `.Sequence`) are kept verbatim under
 * {@link TAIL_KEY}.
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
  const payload =
    document.tail.length === 0 ? tree : { ...tree, [TAIL_KEY]: document.tail.toString('base64') };
  const data = Buffer.from(
    `${JSON.stringify(payload, null, 2)}${trailingWhitespace(document.text)}`,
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
 * @returns {{ name: string; text: string; tail: Buffer }} The entry name, its
 *   document and the bytes that follow it.
 * @throws {Error} When `path` is not an editable file or holds invalid JSON.
 */
function renderEditable(buffer, path) {
  if (!isEditableName(path)) {
    throw new Error(`${path} is not a ${EDITABLE_EXTENSION} file.`);
  }

  const name = path.slice(0, -EDITABLE_EXTENSION.length);

  /**
   * Parsed JSON payload.
   *
   * @type {unknown}
   */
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

  /**
   * Document without the reserved tail key.
   *
   * @type {Record<string, unknown>}
   */
  const { [TAIL_KEY]: encoded, ...document } = /** @type {Record<string, unknown>} */ (tree);

  if (encoded !== undefined && typeof encoded !== 'string') {
    throw new Error(`${path} has an invalid ${TAIL_KEY} entry.`);
  }

  return {
    name,
    text: stringifyReflexiveObjectText(
      /** @type {import('../utils/reflexive.js').ReflexiveNode} */ (document),
    ),
    tail: encoded === undefined ? Buffer.alloc(0) : Buffer.from(encoded, 'base64'),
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
  const { name, text, tail } = renderEditable(buffer, path);
  const data = encodeRicochet(text, { compress: isCompressedName(name) });

  return { name, data: tail.length === 0 ? data : Buffer.concat([data, tail]) };
}
