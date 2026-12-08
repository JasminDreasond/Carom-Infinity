import { isReflexiveContainer, decodeReflexiveContainer } from '../utils/reflexive-container.js';
import { parseReflexiveObjectText, stringifyReflexiveObjectText } from '../utils/reflexive.js';
import { encodeRicochet } from '../utils/ricochet.js';

/**
 * Editable conversion layer for `.red` mods.
 *
 * A `.red` archive is a plain ZIP, but the files inside are a mix of opaque
 * binaries (PNG, OGG, ...) and Reflexive's own text format. Extracting the
 * archive verbatim is lossless but useless for a human, so `--editable` runs
 * every entry through {@link toEditable} first:
 *
 * - Reflexive documents (compressed container or plain text) become `.json`.
 * - Known binaries keep their bytes and get the extension their magic number
 *   says they should have (`logo.dat` holding a PNG becomes `logo.dat.png`).
 * - Everything else is written verbatim.
 *
 * Every transformation is recorded in a {@link MANIFEST_NAME} manifest so
 * {@link fromEditable} can rebuild the exact entry the game expects.
 *
 * @module mods/convert
 */

/** Name of the manifest written next to the extracted files. */
export const MANIFEST_NAME = '.carom-mod.json';

/** Manifest schema version. */
export const MANIFEST_VERSION = 1;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SEVEN_ZIP = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);

/**
 * @typedef {object} EditableEntry
 * @property {string} name Path of the entry inside the archive (forward slashes).
 * @property {string} path Path of the file on disk, relative to the extraction root.
 * @property {'binary' | 'reflexive-json'} encoding How the file was written.
 * @property {string} format Detected format (`png`, `reflexive`, `binary`, ...).
 * @property {boolean} [compressed] Reflexive only: whether the source was a container.
 * @property {number} [containerVersion] Reflexive only: container version byte.
 * @property {string} [trailing] Reflexive only: whitespace that followed the last
 *   `}`, so the rebuilt document keeps the original trailing blank lines.
 */

/**
 * @typedef {object} ModManifest
 * @property {number} version
 * @property {string} generator
 * @property {EditableEntry[]} files
 */

/**
 * @param {Buffer} buffer
 * @param {Buffer} bytes
 * @returns {boolean}
 */
function startsWith(buffer, bytes) {
  return buffer.length >= bytes.length && buffer.subarray(0, bytes.length).equals(bytes);
}

/**
 * @param {Buffer} buffer
 * @param {number} offset
 * @param {number} length
 * @returns {string}
 */
function ascii(buffer, offset, length) {
  return buffer.toString('latin1', offset, offset + length);
}

/**
 * Magic-number table. Order matters: the first match wins, so the more specific
 * signatures come first.
 *
 * @type {Array<{ format: string; extension: string; test: (buffer: Buffer) => boolean }>}
 */
const FORMATS = [
  { format: 'png', extension: '.png', test: (b) => startsWith(b, PNG) },
  {
    format: 'jpeg',
    extension: '.jpg',
    test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  { format: 'gif', extension: '.gif', test: (b) => ascii(b, 0, 4) === 'GIF8' },
  { format: 'bmp', extension: '.bmp', test: (b) => ascii(b, 0, 2) === 'BM' },
  { format: 'dds', extension: '.dds', test: (b) => ascii(b, 0, 4) === 'DDS ' },
  { format: 'ogg', extension: '.ogg', test: (b) => ascii(b, 0, 4) === 'OggS' },
  {
    format: 'wav',
    extension: '.wav',
    test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE',
  },
  {
    format: 'avi',
    extension: '.avi',
    test: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'AVI ',
  },
  {
    format: 'mp3',
    extension: '.mp3',
    test: (b) =>
      ascii(b, 0, 3) === 'ID3' || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  },
  { format: 'zip', extension: '.zip', test: (b) => ascii(b, 0, 4) === 'PK\x03\x04' },
  { format: '7z', extension: '.7z', test: (b) => startsWith(b, SEVEN_ZIP) },
  {
    format: 'swf',
    extension: '.swf',
    test: (b) => ['FWS', 'CWS', 'ZWS'].includes(ascii(b, 0, 3)),
  },
  {
    format: 'ttf',
    extension: '.ttf',
    test: (b) => ascii(b, 0, 4) === '\x00\x01\x00\x00' || ascii(b, 0, 4) === 'true',
  },
  { format: 'otf', extension: '.otf', test: (b) => ascii(b, 0, 4) === 'OTTO' },
];

/**
 * Detects the format of `buffer` from its magic number.
 *
 * @param {Buffer} buffer
 * @returns {{ format: string; extension: string }} `binary` when nothing matches.
 */
export function detectFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { format: 'binary', extension: '' };
  }

  for (const entry of FORMATS) {
    if (entry.test(buffer)) return { format: entry.format, extension: entry.extension };
  }

  return { format: 'binary', extension: '' };
}

/**
 * Heuristic that recognises the hierarchical Reflexive text format without
 * relying on the file extension (mods are not consistent about it).
 *
 * @param {Buffer} buffer
 * @returns {boolean}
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
 * Checks that a Reflexive document survives a JSON round-trip untouched.
 *
 * @param {Buffer} data Serialised JSON, as written to disk.
 * @param {EditableEntry} entry Manifest entry describing the conversion.
 * @param {string} text Original document text.
 * @returns {boolean}
 */
function isLossless(data, entry, text) {
  try {
    return fromEditable(data, entry).equals(Buffer.from(text, 'latin1'));
  } catch {
    return false;
  }
}

/**
 * Converts an archive entry into its editable representation.
 *
 * The conversion is only kept when it is provably lossless: the document is
 * re-serialised and compared with the source, and anything that does not match
 * (the shared parser drops whitespace-only lines, for example) falls back to a
 * verbatim copy. That keeps `extract --editable` safe for every archive, even
 * the ones the parser cannot represent yet.
 *
 * @param {Buffer} buffer Raw entry contents.
 * @param {string} name Entry name inside the archive (forward slashes).
 * @returns {{ data: Buffer; entry: EditableEntry }}
 */
export function toEditable(buffer, name) {
  const detected = detectFormat(buffer);

  if (detected.format === 'binary') {
    const reflexive = decodeReflexiveBuffer(buffer);

    if (reflexive !== null) {
      const tree = parseReflexiveObjectText(reflexive.text);
      const trailing = /\s*$/.exec(reflexive.text)?.[0] ?? '';
      const entry = {
        name,
        path: `${name}.json`,
        encoding: /** @type {const} */ ('reflexive-json'),
        format: 'reflexive',
        compressed: reflexive.compressed,
        containerVersion: reflexive.version,
        ...(trailing === '\r\n' ? {} : { trailing }),
      };
      const data = Buffer.from(`${JSON.stringify(tree, null, 2)}\n`, 'utf8');

      if (isLossless(data, entry, reflexive.text)) {
        return { data, entry };
      }
    }
  }

  const suffix =
    detected.extension !== '' && !name.toLowerCase().endsWith(detected.extension)
      ? detected.extension
      : '';

  return {
    data: buffer,
    entry: { name, path: `${name}${suffix}`, encoding: 'binary', format: detected.format },
  };
}

/**
 * Rebuilds the bytes the game expects from an editable file.
 *
 * @param {Buffer} buffer Contents of the file on disk.
 * @param {EditableEntry} entry Manifest entry that produced the file.
 * @returns {Buffer}
 */
export function fromEditable(buffer, entry) {
  if (entry.encoding !== 'reflexive-json') return buffer;

  const tree = JSON.parse(buffer.toString('utf8'));
  const text = stringifyReflexiveObjectText(tree);
  // The stringifier always ends with a single EOL; restore the exact run of
  // whitespace the retail file used (some end with a blank line, some do not).
  const normalized =
    entry.trailing === undefined ? text : `${text.replace(/\s*$/, '')}${entry.trailing}`;

  return encodeRicochet(normalized, {
    compress: entry.compressed !== false,
    version: entry.containerVersion,
  });
}

/**
 * @param {EditableEntry[]} files
 * @returns {ModManifest}
 */
export function createManifest(files) {
  return { version: MANIFEST_VERSION, generator: 'carom-infinity-builder', files };
}

/**
 * @param {Buffer} buffer
 * @returns {ModManifest}
 * @throws {Error} When the manifest is not a JSON object with a `files` array.
 */
export function parseManifest(buffer) {
  const parsed = JSON.parse(buffer.toString('utf8'));

  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.files)) {
    throw new Error(`Invalid ${MANIFEST_NAME}: expected a "files" array.`);
  }

  return parsed;
}
