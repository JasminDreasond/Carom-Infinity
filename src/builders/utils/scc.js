/**
 * Parser for the `vssver2.scc` files shipped with Ricochet Infinity.
 *
 * Despite the `.scc` extension, these are **not** the Visual SourceSafe
 * database files of the same name. They are a tiny little-endian index that the
 * original build process dropped next to every asset folder. Each file records
 * the original source-control root (e.g.
 * `$/Ricochet Infinity/Game/Data/Music/Alien`) followed by one entry per file
 * that used to live in that folder.
 *
 * Layout (all integers little-endian):
 *
 * ```text
 * 0x00  u16  magic      0x1234
 * 0x02  u16  version    always 1 in the retail data
 * 0x04  u32  signature  0x7e259eae
 * 0x08  u8[12] guid     b3 2b 33 4a b2 06 d2 ff 78 7b cf 69
 * 0x14  u32  unknown    (varies per file)
 * 0x18  u32  unknown    (varies per file)
 * 0x1c  u32  count      number of entries
 * 0x20  Entry[count]    count * 16 bytes
 *        string root    NUL-terminated latin1
 *        string names[] count * NUL-terminated latin1
 * ```
 *
 * Each {@link SccEntry} is 16 bytes: `u32 id`, `u32 hash1`, `u32 hash2` and
 * `u32 flags`. The i-th entry is named by the (i + 1)-th string, because the
 * first string is the source-control root shared by the whole folder.
 */

/** First two bytes of every supported `.scc` file. */
const SCC_MAGIC = 0x1234;

/** Size of the fixed header, in bytes. */
const HEADER_SIZE = 32;

/** Size of a single entry, in bytes. */
const ENTRY_SIZE = 16;

/**
 * One file recorded in an `.scc` index.
 *
 * @typedef {object} SccEntry
 * @property {number} id Numeric identifier assigned by the build tool.
 * @property {number} hash1 First 32-bit hash of the original file.
 * @property {number} hash2 Second 32-bit hash of the original file.
 * @property {number} flags Per-file flags (2, 3 and 4 in the retail data).
 * @property {string} name File name, without any directory component.
 */

/**
 * A decoded `vssver2.scc` file.
 *
 * @typedef {object} SccFile
 * @property {number} version Format version (always `1` in the retail data).
 * @property {string} signature File signature, as a `0x`-prefixed hex string.
 * @property {string} guid 12-byte GUID, as a lower-case hex string.
 * @property {string} root Source-control root the folder was built from.
 * @property {SccEntry[]} entries One entry per file, in file order.
 */

/**
 * Checks whether a buffer starts with a valid `.scc` header.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {boolean} `true` when `buffer` starts with a valid `.scc` header.
 */
export function isScc(buffer) {
  return buffer.length >= HEADER_SIZE && buffer.readUInt16LE(0) === SCC_MAGIC;
}

/**
 * Decodes a `vssver2.scc` buffer.
 *
 * @param {Buffer} buffer Raw file contents.
 * @returns {SccFile} The decoded index.
 * @throws {Error} When the buffer is not a valid `.scc` file.
 */
export function parseScc(buffer) {
  if (!isScc(buffer)) {
    throw new Error('Not a Visual SourceSafe .scc file (bad magic).');
  }

  const version = buffer.readUInt16LE(2);
  const signature = `0x${buffer.readUInt32LE(4).toString(16).padStart(8, '0')}`;
  const guid = buffer.subarray(8, 20).toString('hex');
  const count = buffer.readUInt32LE(28);

  const stringsStart = HEADER_SIZE + count * ENTRY_SIZE;

  if (stringsStart > buffer.length) {
    throw new Error(`Corrupt .scc file: ${count} entries do not fit in ${buffer.length} byte(s).`);
  }

  // The string table is a flat run of NUL-terminated latin1 strings: the root
  // path followed by one file name per entry.
  /**
   * NUL-terminated strings, root first.
   *
   * @type {string[]}
   */
  const strings = [];
  let offset = stringsStart;

  while (offset < buffer.length) {
    let end = offset;
    while (end < buffer.length && buffer[end] !== 0) end += 1;
    strings.push(buffer.subarray(offset, end).toString('latin1'));
    offset = end + 1;
  }

  /**
   * Decoded entries, in file order.
   *
   * @type {SccEntry[]}
   */
  const entries = [];

  for (let index = 0; index < count; index += 1) {
    const base = HEADER_SIZE + index * ENTRY_SIZE;

    entries.push({
      id: buffer.readUInt32LE(base),
      hash1: buffer.readUInt32LE(base + 4),
      hash2: buffer.readUInt32LE(base + 8),
      flags: buffer.readUInt32LE(base + 12),
      name: strings[index + 1] ?? '',
    });
  }

  return {
    version,
    signature,
    guid,
    root: strings[0] ?? '',
    entries,
  };
}
