/**
 * Decoder for the `Compressed Thumbnail` binary blocks embedded in a level
 * file.
 *
 * The binary is stored in the Reflexive text format as
 * `<n> bytes of binary in ASCII esc` and uses `!` as the escape marker:
 * bytes 0x00-0x20 map to `!` + (byte + 0x26), and the four special bytes
 * (`!`, `{`, `}`, 0xFF) have their own escape code.
 *
 * @module builders/utils/thumbnail
 */

/** Escape code to byte for the bytes outside the 0x00-0x20 range. */
const SPECIAL_ESCAPES = new Map([
  [0x22, 0x21],
  [0x23, 0xff],
  [0x24, 0x7b],
  [0x25, 0x7d],
]);

/** Maximum number of escaped characters per line in a binary block. */
const LINE_WIDTH = 96;

/**
 * Guesses the MIME type of an image from its magic numbers.
 *
 * @param {Uint8Array} bytes Image bytes.
 * @returns {string} MIME type.
 */
export function detectImageMime(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }

  return 'application/octet-stream';
}

/**
 * Decodes one `Compressed Thumbnail` block into its raw image bytes.
 *
 * @param {unknown} block Binary block as parsed by `parseReflexiveObjectText`.
 * @returns {Uint8Array | undefined} The image bytes, or `undefined` when the
 *   block is missing or empty.
 */
export function decodeThumbnailBlock(block) {
  if (block === null || typeof block !== 'object') return undefined;

  const lines = /** @type {{ __binary__?: unknown }} */ (block).__binary__;
  if (!Array.isArray(lines)) return undefined;

  const raw = lines.map((line) => String(line).replace(/^\t+/, '')).join('');

  if (raw.length === 0) return undefined;

  const bytes = [];

  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index) & 0xff;

    if (code !== 0x21) {
      bytes.push(code);
      continue;
    }

    index += 1;
    if (index >= raw.length) break;

    const escaped = raw.charCodeAt(index) & 0xff;

    if (SPECIAL_ESCAPES.has(escaped)) {
      bytes.push(SPECIAL_ESCAPES.get(escaped));
    } else if (escaped >= 0x26 && escaped <= 0x46) {
      bytes.push(escaped - 0x26);
    } else {
      // Unknown escape: keep the raw byte so a newer file still opens.
      bytes.push(escaped);
    }
  }

  return bytes.length > 0 ? Uint8Array.from(bytes) : undefined;
}

/**
 * Escapes one byte using the same `ASCII esc` table as the game.
 *
 * @param {number} byte Byte to escape.
 * @returns {string} The escaped representation (one or two characters).
 */
function escapeByte(byte) {
  if (byte === 0x21) return '!"';
  if (byte === 0xff) return '!#';
  if (byte === 0x7b) return '!$';
  if (byte === 0x7d) return '!%';
  if (byte <= 0x20) return `!${String.fromCharCode(byte + 0x26)}`;

  return String.fromCharCode(byte);
}

/**
 * Encodes raw image bytes as a `Compressed Thumbnail` block.
 *
 * @param {Uint8Array} bytes Raw image bytes.
 * @param {string} [indent] Line indentation used by the surrounding block.
 * @returns {{ __class__: string, __binary__: string[] } | string} The
 *   serialisable block, or the header string when there are no bytes.
 */
export function encodeThumbnailBlock(bytes, indent = '\t\t\t\t') {
  const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const header = `${data.byteLength} bytes of binary in ASCII esc`;

  if (data.byteLength === 0) return header;

  /** @type {string[]} */
  const lines = [];
  let current = '';

  for (const byte of data) {
    const token = escapeByte(byte);

    if (current.length > 0 && current.length + token.length > LINE_WIDTH) {
      lines.push(`${indent}${current}`);
      current = '';
    }

    current += token;
  }

  if (current.length > 0) lines.push(`${indent}${current}`);

  return { __class__: header, __binary__: lines };
}

/**
 * Extracts the thumbnail of one parsed round.
 *
 * @param {unknown} round Parsed round (`BrickLayout#toJSON()`).
 * @returns {Uint8Array | undefined} The image bytes, when present.
 */
export function thumbnailFromRound(round) {
  if (round === null || typeof round !== 'object' || Array.isArray(round)) return undefined;

  return decodeThumbnailBlock(
    /** @type {Record<string, unknown>} */ (round)['Compressed Thumbnail'],
  );
}

/**
 * Extracts the preview thumbnail of a parsed level pack.
 *
 * `Round To Get Image From` points at the round the editor captured the
 * thumbnail from. When it is missing or out of range, the first round with a
 * thumbnail wins.
 *
 * @param {LevelPackFile} raw Parsed level pack (`LevelPack#toJSON()`).
 * @returns {Uint8Array | undefined} The image bytes, or `undefined` when the
 *   pack has no thumbnail.
 */
export function thumbnailFromLevelPack(raw) {
  const root = /** @type {ReflexiveObject} */ (/** @type {unknown} */ (raw));
  const list = root['Round List'];
  const rounds =
    list !== null && typeof list === 'object' && !Array.isArray(list)
      ? /** @type {ReflexiveObject} */ (list).Round
      : undefined;

  if (rounds === undefined) return undefined;

  const items = Array.isArray(rounds) ? rounds : [rounds];
  const preferred = Number(raw['Round To Get Image From'] ?? 0);
  const ordered =
    Number.isInteger(preferred) && preferred >= 0 && preferred < items.length
      ? [items[preferred], ...items.filter((_, index) => index !== preferred)]
      : items;

  for (const round of ordered) {
    if (round === null || typeof round !== 'object') continue;

    const thumbnail = decodeThumbnailBlock(
      /** @type {ReflexiveObject} */ (round)['Compressed Thumbnail'],
    );

    if (thumbnail !== undefined) return thumbnail;
  }

  return undefined;
}
