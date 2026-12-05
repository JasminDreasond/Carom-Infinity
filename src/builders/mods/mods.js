import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

import { listZipEntries, readZipEntry, restoreZipSignature } from '../zip/zip.js';
import { createZip } from '../zip/zip-writer.js';

/**
 * Helpers for the `.red` mod format.
 *
 * A `.red` file is a plain ZIP archive that the retail game overlays on top of
 * its own assets. Two of the retail archives ship as 0-byte placeholders, so
 * every reader here tolerates non-ZIP input instead of throwing.
 */

export const MOD_EXTENSION = '.red';

/**
 * @typedef {object} ModEntry
 * @property {string} name Path inside the archive, always forward slashes.
 * @property {number} size Uncompressed size in bytes.
 * @property {number} compressedSize Size on disk in bytes.
 * @property {boolean} stored `true` when the entry is not compressed.
 */

/**
 * @typedef {object} ModArchive
 * @property {string} file Absolute path of the `.red` file.
 * @property {string} name Base name without the extension.
 * @property {ModEntry[]} entries
 * @property {number} bytes Total uncompressed size.
 */

/**
 * @param {string} file
 * @returns {boolean} `true` when the file starts with a ZIP local header.
 */
export function isZipFile(file) {
  const handle = fsSync.openSync(file, 'r');
  try {
    const header = Buffer.alloc(4);
    const read = fsSync.readSync(handle, header, 0, 4, 0);
    return read === 4 && header.readUInt32LE(0) === 0x04034b50;
  } finally {
    fsSync.closeSync(handle);
  }
}

/**
 * Lists every `.red` file inside a directory.
 *
 * @param {string} dir
 * @returns {string[]} Absolute paths, sorted for deterministic output.
 */
export function findMods(dir) {
  let names;
  try {
    names = fsSync.readdirSync(dir);
  } catch {
    return [];
  }

  return names
    .filter((name) => name.toLowerCase().endsWith(MOD_EXTENSION))
    .sort()
    .map((name) => path.join(dir, name));
}

/**
 * Reads a `.red` archive and repairs its End Of Central Directory signature.
 *
 * @param {string} file
 * @returns {Promise<Buffer>} The archive bytes, ready to be parsed.
 * @throws {Error} When the file is missing or is not a ZIP archive.
 */
async function readArchive(file) {
  const buffer = await fs.readFile(file).catch((error) => {
    if (error.code === 'ENOENT') throw new Error(`File not found: ${file}`);
    if (error.code === 'EISDIR') throw new Error(`Not a file: ${file}`);
    throw error;
  });

  if (buffer.length === 0) {
    throw new Error(`Empty file (0 bytes): ${path.basename(file)}`);
  }

  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Not a ZIP archive: ${path.basename(file)}`);
  }

  restoreZipSignature(buffer);
  return buffer;
}

/**
 * Reads the central directory of a `.red` archive.
 *
 * @param {string} file
 * @returns {Promise<ModArchive>}
 * @throws {Error} When the file is not a readable ZIP archive.
 */
export async function readMod(file) {
  const buffer = await readArchive(file);

  const entries = listZipEntries(buffer).map((entry) => ({
    name: entry.name,
    size: entry.uncompressedSize,
    compressedSize: entry.compressedSize,
    stored: entry.method === 0,
  }));

  return {
    file,
    name: path.basename(file, path.extname(file)),
    entries,
    bytes: entries.reduce((total, entry) => total + entry.size, 0),
  };
}

/**
 * Extracts a `.red` archive into `targetDir`.
 *
 * @param {string} file
 * @param {string} targetDir
 * @returns {Promise<number>} Number of files written.
 * @throws {Error} When the archive is not a readable ZIP file.
 */
export async function extractMod(file, targetDir) {
  const buffer = await readArchive(file);

  let files = 0;

  for (const entry of listZipEntries(buffer)) {
    const relative = entry.name.replace(/\\/g, '/');

    if (relative.startsWith('/') || relative.split('/').includes('..')) {
      throw new Error(`Refusing to extract unsafe path: ${entry.name}`);
    }

    const target = path.join(targetDir, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, readZipEntry(buffer, entry));
    files += 1;
  }

  return files;
}

/**
 * Recursively lists every file below `dir`, as POSIX-style relative paths.
 *
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]}
 */
function walkRelative(dir, prefix = '') {
  /** @type {string[]} */
  const results = [];

  for (const entry of fsSync
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      results.push(...walkRelative(path.join(dir, entry.name), relative));
    } else if (entry.isFile()) {
      results.push(relative);
    }
  }

  return results;
}

/**
 * Packs a directory into a `.red` archive.
 *
 * @param {string} sourceDir Directory whose contents become the archive root.
 * @param {string} targetFile Output `.red` path.
 * @param {{ compression?: 'stored' | 'deflate'; mtime?: Date }} [options]
 * @returns {Promise<{ files: number; bytes: number }>}
 * @throws {Error} When `sourceDir` is not a directory.
 */
export async function packMod(sourceDir, targetFile, options = {}) {
  const stats = await fs.stat(sourceDir).catch(() => null);

  if (stats === null || !stats.isDirectory()) {
    throw new Error(`Not a directory: ${sourceDir}`);
  }

  const names = walkRelative(sourceDir);

  if (names.length === 0) {
    throw new Error(`Refusing to pack an empty directory: ${sourceDir}`);
  }

  const inputs = await Promise.all(
    names.map(async (name) => ({
      name,
      data: await fs.readFile(path.join(sourceDir, name)),
    })),
  );

  const archive = createZip(inputs, {
    compression: options.compression ?? 'stored',
    mtime: options.mtime,
  });

  await fs.mkdir(path.dirname(targetFile), { recursive: true });
  await fs.writeFile(targetFile, archive);

  return {
    files: inputs.length,
    bytes: inputs.reduce((total, input) => total + input.data.length, 0),
  };
}
