import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { join, basename, extname, dirname } from 'node:path';

import { listZipEntries, readZipEntry, restoreZipSignature } from '../zip/zip.js';
import { createZip } from '../zip/zip-writer.js';
import {
  MANIFEST_NAME,
  createManifest,
  fromEditable,
  parseManifest,
  toEditable,
} from './convert.js';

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
 * @param {string} dir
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
 * @param {string} file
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
    name: basename(file, extname(file)),
    entries,
    bytes: entries.reduce((total, entry) => total + entry.size, 0),
  };
}

/**
 * @typedef {object} ExtractOptions
 * @property {boolean} [editable] Convert every entry to an editable format and
 *   write a {@link MANIFEST_NAME} manifest so {@link packMod} can rebuild it.
 */

/**
 * Extracts a `.red` archive into `targetDir`.
 *
 * @param {string} file
 * @param {string} targetDir
 * @param {ExtractOptions} [options]
 * @returns {Promise<number>} Number of files written.
 * @throws {Error} When the archive is not a readable ZIP file.
 */
export async function extractMod(file, targetDir, options = {}) {
  const buffer = await readArchive(file);

  /** @type {import('./convert.js').EditableEntry[]} */
  const manifest = [];
  let files = 0;

  for (const entry of listZipEntries(buffer)) {
    const relative = entry.name.replace(/\\/g, '/');

    if (relative.startsWith('/') || relative.split('/').includes('..')) {
      throw new Error(`Refusing to extract unsafe path: ${entry.name}`);
    }

    const data = readZipEntry(buffer, entry);

    if (options.editable !== true) {
      const target = join(targetDir, relative);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, data);
      files += 1;
      continue;
    }

    const editable = toEditable(data, relative);
    const target = join(targetDir, editable.entry.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, editable.data);
    manifest.push(editable.entry);
    files += 1;
  }

  if (options.editable === true) {
    await writeFile(
      join(targetDir, MANIFEST_NAME),
      `${JSON.stringify(createManifest(manifest), null, 2)}\n`,
      'utf8',
    );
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
 * Reads the editable manifest of `sourceDir`, when there is one.
 *
 * @param {string} sourceDir
 * @returns {Promise<import('./convert.js').ModManifest | null>}
 */
async function readManifest(sourceDir) {
  const buffer = await readFile(join(sourceDir, MANIFEST_NAME)).catch(() => null);
  return buffer === null ? null : parseManifest(buffer);
}

/**
 * Packs a directory into a `.red` archive.
 *
 * When `sourceDir` holds a {@link MANIFEST_NAME} manifest (written by
 * `mods extract --editable`), every entry is converted back to the format the
 * game expects before being written to the archive.
 *
 * @param {string} sourceDir Directory whose contents become the archive root.
 * @param {string} targetFile Output `.red` path.
 * @param {{ compression?: 'stored' | 'deflate'; mtime?: Date }} [options]
 * @returns {Promise<{ files: number; bytes: number }>}
 * @throws {Error} When `sourceDir` is not a directory.
 */
export async function packMod(sourceDir, targetFile, options = {}) {
  const stats = await stat(sourceDir).catch(() => null);

  if (stats === null || !stats.isDirectory()) {
    throw new Error(`Not a directory: ${sourceDir}`);
  }

  const manifest = await readManifest(sourceDir);
  const inputs =
    manifest === null
      ? await readPlainInputs(sourceDir)
      : await readEditableInputs(sourceDir, manifest);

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

/**
 * @param {string} sourceDir
 * @returns {Promise<import('../zip/zip-writer.js').ZipInput[]>}
 */
async function readPlainInputs(sourceDir) {
  const names = walkRelative(sourceDir).filter((name) => name !== MANIFEST_NAME);

  return Promise.all(
    names.map(async (name) => ({
      name,
      data: await readFile(join(sourceDir, name)),
    })),
  );
}

/**
 * @param {string} sourceDir
 * @param {import('./convert.js').ModManifest} manifest
 * @returns {Promise<import('../zip/zip-writer.js').ZipInput[]>}
 */
async function readEditableInputs(sourceDir, manifest) {
  /** @type {import('../zip/zip-writer.js').ZipInput[]} */
  const inputs = [];

  for (const entry of manifest.files) {
    const buffer = await readFile(join(sourceDir, entry.path));
    inputs.push({ name: entry.name, data: fromEditable(buffer, entry) });
  }

  return inputs;
}
