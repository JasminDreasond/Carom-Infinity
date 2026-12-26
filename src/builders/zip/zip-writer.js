import { deflateRawSync } from 'node:zlib';

/**
 * Minimal, dependency-free ZIP writer.
 *
 * Ricochet Infinity loads `.red` mods as plain ZIP archives and every retail
 * archive uses the `stored` method, so that is the default here. `deflate` is
 * available for hand-authored mods that would rather save space.
 */

/**
 * CRC-32 lookup table, built once on first use.
 *
 * `zlib.crc32` only exists in Node 20.15+, and the browser polyfill does not
 * ship it at all, so the checksum is computed here.
 *
 * @type {Uint32Array | null}
 */
let crcTable = null;

/**
 * Computes the CRC-32 of a buffer, as the ZIP format expects.
 *
 * @param {Uint8Array} data Bytes to checksum.
 * @returns {number} The unsigned 32-bit checksum.
 */
function crc32(data) {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);

    for (let index = 0; index < 256; index += 1) {
      let value = index;

      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }

      crcTable[index] = value >>> 0;
    }
  }

  let crc = 0xffffffff;

  for (let index = 0; index < data.length; index += 1) {
    crc = /** @type {Uint32Array} */ (crcTable)[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;

/**
 * The retail archives are written by a tool that stamps version 1.0 on stored
 * entries, so mirroring that keeps repacked mods byte-identical.
 */
const VERSION_STORED = 10;

/** Version 2.0 — the minimum that understands the deflate method. */
const VERSION_DEFLATE = 20;

/** 1980-01-01 00:00:00, the lowest value a DOS timestamp can hold. */
export const DOS_EPOCH = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

/**
 * One file to store in the archive.
 *
 * @typedef {object} ZipInput
 * @property {string} name Forward-slash separated path inside the archive.
 * @property {Buffer} data Uncompressed file contents.
 */

/**
 * Options accepted by {@link createZip}.
 *
 * @typedef {object} ZipWriteOptions
 * @property {'stored' | 'deflate'} [compression] Defaults to `stored`.
 * @property {Date} [mtime] Timestamp stamped on every entry.
 */

/**
 * Converts a `Date` into the DOS date/time pair used by the ZIP format.
 *
 * @param {Date} date Timestamp to convert.
 * @returns {{ time: number; date: number }} DOS time and date fields.
 */
function toDosDateTime(date) {
  const year = Math.max(1980, date.getUTCFullYear());

  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

/**
 * Builds a ZIP archive in memory.
 *
 * @param {ZipInput[]} inputs Entries to write, in order.
 * @param {ZipWriteOptions} [options] Compression and timestamp overrides.
 * @returns {Buffer} The archive bytes.
 * @throws {TypeError} When an entry name is empty or absolute.
 * @throws {RangeError} When two entries share the same name.
 */
export function createZip(inputs, options = {}) {
  const method = options.compression === 'deflate' ? 8 : 0;
  const version = method === 8 ? VERSION_DEFLATE : VERSION_STORED;
  const { time, date } = toDosDateTime(options.mtime ?? DOS_EPOCH);

  /**
   * Local file headers and payloads, in order.
   *
   * @type {Buffer[]}
   */
  const localParts = [];
  /**
   * Central directory records, in order.
   *
   * @type {Buffer[]}
   */
  const centralParts = [];

  /**
   * Entry names already written, to reject duplicates.
   *
   * @type {Set<string>}
   */
  const seen = new Set();
  let offset = 0;

  for (const input of inputs) {
    const name = input.name.replace(/\\/g, '/');

    if (name.length === 0 || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
      throw new TypeError(`Invalid ZIP entry name: "${input.name}".`);
    }
    if (seen.has(name)) {
      throw new RangeError(`Duplicate ZIP entry: "${name}".`);
    }
    seen.add(name);

    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(input.data);
    const body = method === 8 ? deflateRawSync(input.data, { level: 9 }) : input.data;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(version, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(input.data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(version, 4);
    central.writeUInt16LE(version, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(input.data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIGNATURE, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(inputs.length, 8);
  eocd.writeUInt16LE(inputs.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}
