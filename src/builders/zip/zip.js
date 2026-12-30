import { Buffer } from 'buffer';

import { inflateRaw } from '#builders/zip/inflate';

/**
 * Minimal, dependency-free ZIP reader.
 *
 * Ricochet Infinity ships its assets inside `data.dat`, which is a plain ZIP
 * archive whose End Of Central Directory signature was patched from `PK\x05\x06`
 * to `RE\x05\x06` to discourage casual browsing. Everything else is standard.
 */

const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const EOCD_PATCHED = Buffer.from([0x52, 0x45, 0x05, 0x06]);
const EOCD_REAL = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

/**
 * One file entry from the central directory.
 *
 * @typedef {object} ZipEntry
 * @property {string} name Forward-slash separated path inside the archive.
 * @property {number} method 0 (stored) or 8 (deflate).
 * @property {number} compressedSize Compressed size in bytes.
 * @property {number} uncompressedSize Uncompressed size in bytes.
 * @property {number} crc32 CRC-32 of the uncompressed data.
 * @property {number} localHeaderOffset Byte offset of the local header.
 * @property {number} flags General-purpose bit flags.
 */

/**
 * Restores the ZIP End Of Central Directory signature that Reflexive patched out.
 *
 * @param {Buffer} buffer Archive bytes (mutated in place when patched).
 * @returns {Buffer} The same buffer, for chaining.
 * @throws {RangeError} When no ZIP End Of Central Directory record can be found.
 */
export function restoreZipSignature(buffer) {
  const eocD = buffer.lastIndexOf(EOCD_REAL);
  if (eocD !== -1) return buffer;

  const patched = buffer.lastIndexOf(EOCD_PATCHED);
  if (patched === -1) {
    throw new RangeError('Not a ZIP archive: End Of Central Directory record not found.');
  }

  EOCD_REAL.copy(buffer, patched);
  return buffer;
}

/**
 * Finds the End Of Central Directory record.
 *
 * @param {Buffer} buffer Archive bytes.
 * @returns {number} Byte offset of the End Of Central Directory record.
 * @throws {RangeError} When the record is missing.
 */
function findEndOfCentralDirectory(buffer) {
  const offset = buffer.lastIndexOf(EOCD_REAL);
  if (offset === -1) {
    throw new RangeError('Not a ZIP archive: End Of Central Directory record not found.');
  }
  return offset;
}

/**
 * Lists every file entry of a ZIP archive, in central-directory order.
 *
 * @param {Buffer} buffer Archive bytes.
 * @returns {ZipEntry[]} One entry per file, in central-directory order.
 * @throws {RangeError} When the archive is truncated or malformed.
 */
export function listZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);

  const entryCount = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  // A ZIP appended to another file (or to a stub executable) has a non-zero
  // start offset. Every offset stored in the archive is relative to the start
  // of the archive, not to the start of the buffer.
  const archiveOffset = Math.max(0, eocd - directorySize - directoryOffset);

  /**
   * Entries decoded so far.
   *
   * @type {ZipEntry[]}
   */
  const entries = [];
  let cursor = archiveOffset + directoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new RangeError(`Corrupt ZIP central directory at entry ${index}.`);
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc32 = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = archiveOffset + buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);

    if (!name.endsWith('/')) {
      entries.push({
        name,
        method,
        compressedSize,
        uncompressedSize,
        crc32,
        localHeaderOffset,
        flags,
      });
    }

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/**
 * Decompresses a single entry.
 *
 * Asynchronous because the browser inflates with `DecompressionStream`, which
 * is the only decompressor a tab has.
 *
 * @param {Buffer} buffer Archive bytes.
 * @param {ZipEntry} entry Entry previously returned by {@link listZipEntries}.
 * @returns {Promise<Buffer>} The decompressed file contents.
 * @throws {RangeError} When the local header is invalid or the method is unsupported.
 */
export async function readZipEntry(buffer, entry) {
  const header = entry.localHeaderOffset;
  if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== LOCAL_SIGNATURE) {
    throw new RangeError(`Corrupt ZIP local header for "${entry.name}".`);
  }

  const nameLength = buffer.readUInt16LE(header + 26);
  const extraLength = buffer.readUInt16LE(header + 28);
  const start = header + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;

  if (end > buffer.length) {
    throw new RangeError(`Truncated ZIP entry "${entry.name}".`);
  }

  const payload = buffer.subarray(start, end);

  if (entry.method === 0) {
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  }

  if (entry.method === 8) return Buffer.from(await inflateRaw(payload));

  throw new RangeError(`Unsupported ZIP compression method ${entry.method} for "${entry.name}".`);
}
