import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { join, basename, extname, dirname } from 'node:path';

import { listZipEntries, readZipEntry, restoreZipSignature } from '#builders/zip/zip.js';
import { createZip } from '#builders/zip/zip-writer.js';
import { fromEditable, isEditableName, toEditable } from '#builders/mods/convert.js';

/**
 * Helpers for the `.red` mod format.
 *
 * A `.red` file is a plain ZIP archive that the retail game overlays on top of
 * its own assets. Two of the retail archives ship as 0-byte placeholders, so
 * every reader here tolerates non-ZIP input instead of throwing.
 */

export const MOD_EXTENSION = '.red';

/**
 * One file inside a `.red` archive.
 *
 * @typedef {object} ModEntry
 * @property {string} name Path inside the archive, always forward slashes.
 * @property {number} size Uncompressed size in bytes.
 * @property {number} compressedSize Size on disk in bytes.
 * @property {boolean} stored `true` when the entry is not compressed.
 */

/**
 * Central directory of a `.red` archive.
 *
 * @typedef {object} ModArchive
 * @property {string} file Absolute path of the `.red` file.
 * @property {string} name Base name without the extension.
 * @property {ModEntry[]} entries Files in the archive.
 * @property {number} bytes Total uncompressed size.
 */

/**
 * Checks whether a file starts with a ZIP local header.
 *
 * @param {string} file Absolute path to test.
 * @returns {boolean} `true` when the file starts with a ZIP local header.
 */
export function isZipFile(file) {
  const handle = openSync(file, 'r');
  try {
    const header = Buffer.alloc(4);
    const read = readSync(handle, header, 0, 4, 0);
    return read === 4 && header.readUInt32LE(0) === 0x04034b50;
  } finally {
    closeSync(handle);
  }
}

/**
 * Lists every `.red` file inside a directory.
 *
 * @param {string} dir Directory to scan.
 * @returns {string[]} Absolute paths, sorted for deterministic output.
 */
export function findMods(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }

  return names
    .filter((name) => name.toLowerCase().endsWith(MOD_EXTENSION))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * Reads a `.red` archive and repairs its End Of Central Directory signature.
 *
 * @param {string} file Absolute path to the archive.
 * @returns {Promise<Buffer>} The archive bytes, ready to be parsed.
 * @throws {Error} When the file is missing or is not a ZIP archive.
 */
async function readArchive(file) {
  const buffer = await readFile(file).catch((error) => {
    if (error.code === 'ENOENT') throw new Error(`File not found: ${file}`);
    if (error.code === 'EISDIR') throw new Error(`Not a file: ${file}`);
    throw error;
  });

  if (buffer.length === 0) {
    throw new Error(`Empty file (0 bytes): ${basename(file)}`);
  }

  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error(`Not a ZIP archive: ${basename(file)}`);
  }

  restoreZipSignature(buffer);
  return buffer;
}

/**
 * Reads the central directory of a `.red` archive.
 *
 * @param {string} file Absolute path to the `.red` file.
 * @returns {Promise<ModArchive>} The parsed central directory.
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
    name: basename(file, extname(file)),
    entries,
    bytes: entries.reduce((total, entry) => total + entry.size, 0),
  };
}

/**
 * Options accepted by {@link extractMod}.
 *
 * @typedef {object} ExtractOptions
 * @property {boolean} [editable] Write every Reflexive document as JSON (see
 *   {@link toEditable}) so {@link packMod} can rebuild the archive.
 */

/**
 * Extracts a `.red` archive into `targetDir`.
 *
 * @param {string} file Absolute path to the `.red` file.
 * @param {string} targetDir Directory that receives the files.
 * @param {ExtractOptions} [options] Extraction options.
 * @returns {Promise<number>} Number of files written.
 * @throws {Error} When the archive is not a readable ZIP file.
 */
export async function extractMod(file, targetDir, options = {}) {
  const buffer = await readArchive(file);
  let files = 0;

  for (const entry of listZipEntries(buffer)) {
    const relative = entry.name.replace(/\\/g, '/');

    if (relative.startsWith('/') || relative.split('/').includes('..')) {
      throw new Error(`Refusing to extract unsafe path: ${entry.name}`);
    }

    const data = await readZipEntry(buffer, entry);
    const editable = options.editable === true ? toEditable(data, relative) : null;
    const target = join(targetDir, editable?.path ?? relative);

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, editable?.data ?? data);
    files += 1;
  }

  return files;
}

/**
 * Recursively lists every file below `dir`, as POSIX-style relative paths.
 *
 * @param {string} dir Directory to walk.
 * @param {string} [prefix] Prefix prepended to each path.
 * @returns {string[]} POSIX-style relative paths.
 */
function walkRelative(dir, prefix = '') {
  /**
   * Relative paths collected so far.
   *
   * @type {string[]}
   */
  const results = [];

  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  )) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      results.push(...walkRelative(join(dir, entry.name), relative));
    } else if (entry.isFile()) {
      results.push(relative);
    }
  }

  return results;
}

/**
 * Packs a directory into a `.red` archive.
 *
 * Every `*.json` file is converted back into the Reflexive document it came
 * from (see {@link fromEditable}) and every other file is copied verbatim, so
 * `extract --editable` followed by `pack` reproduces the original archive.
 *
 * @param {string} sourceDir Directory whose contents become the archive root.
 * @param {string} targetFile Output `.red` path.
 * @param {{ compression?: 'stored' | 'deflate'; mtime?: Date }} [options] Archive options.
 * @returns {Promise<{ files: number; bytes: number }>} Number of files and bytes written.
 * @throws {Error} When `sourceDir` is not a directory or a `.json` file is invalid.
 */
export async function packMod(sourceDir, targetFile, options = {}) {
  const stats = await stat(sourceDir).catch(() => null);

  if (stats === null || !stats.isDirectory()) {
    throw new Error(`Not a directory: ${sourceDir}`);
  }

  /**
   * Archive entries collected from the directory.
   *
   * @type {import('#builders/zip/zip-writer.js').ZipInput[]}
   */
  const inputs = [];

  for (const name of walkRelative(sourceDir)) {
    const buffer = await readFile(join(sourceDir, name));

    if (!isEditableName(name)) {
      inputs.push({ name, data: buffer });
      continue;
    }

    try {
      inputs.push(fromEditable(buffer, name));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${name}: ${message}`);
    }
  }

  if (inputs.length === 0) {
    throw new Error(`Refusing to pack an empty directory: ${sourceDir}`);
  }

  const archive = createZip(inputs, {
    compression: options.compression ?? 'stored',
    mtime: options.mtime,
  });

  await mkdir(dirname(targetFile), { recursive: true });
  await writeFile(targetFile, archive);

  return {
    files: inputs.length,
    bytes: inputs.reduce((total, input) => total + input.data.length, 0),
  };
}
