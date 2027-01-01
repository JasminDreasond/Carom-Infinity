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
