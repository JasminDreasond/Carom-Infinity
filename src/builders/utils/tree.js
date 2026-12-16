import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Manifests are plain objects keyed by a location path (for example
 * `Environments/Alien/Alien`). Writing them as a single JSON file makes the
 * `dump/data` folder hard to browse and impossible to diff, so every entry is
 * split into its own file, mirroring the key path as folders:
 *
 * ```
 * dump/data/backgrounds/Environments/Alien/Alien.Background.json
 * ```
 *
 * This module is the single place that knows how a key becomes a path, so the
 * builder and the validator always agree on the layout.
 */

/** Characters that are invalid in a Windows path, plus control characters. */
const INVALID_SEGMENT = /[<>:"\\|?*\u0000-\u001f]/g;

/** Keep every segment well below the 255-byte limit of common filesystems. */
const MAX_SEGMENT_LENGTH = 120;

/**
 * Returns the original extension to keep in the file name.
 *
 * A builder that mirrors a single format passes the extension as a string
 * (`.Background`); a builder that mixes formats (`.Frame` and `.Sequence`, or
 * one extension per level pack) passes a function that receives the entry.
 *
 * @callback ManifestExtension
 * @param {string} key Manifest key, exactly as returned by the builder.
 * @param {unknown} value Entry stored under `key`.
 * @param {Record<string, unknown>} entries Every entry of the manifest.
 * @returns {string} Extension to insert before `.json`, dot included.
 */

/**
 * Turns a single path segment into a safe file name.
 *
 * @param {string} segment Raw path segment.
 * @returns {string} A safe file-name segment.
 */
export function sanitizeSegment(segment) {
  let result = segment.replace(INVALID_SEGMENT, '_').trim();

  // Windows strips trailing dots and spaces, which would silently rename files.
  result = result.replace(/[. ]+$/, '');

  if (result.length > MAX_SEGMENT_LENGTH) {
    result = result.slice(0, MAX_SEGMENT_LENGTH);
  }

  if (result.length === 0 || result === '.' || result === '..') return '_';

  return result;
}

/**
 * Converts a manifest key into a unique, relative `.json` path.
 *
 * The original extension is kept so a file in the dump can be traced back to
 * the game file it was built from: `Environments/Alien/Alien` becomes
 * `Environments/Alien/Alien.Background.json`.
 *
 * @param {string} key Manifest key to convert.
 * @param {Set<string>} used Paths already handed out, used to break collisions.
 * @param {ManifestExtension | string | undefined} extension Extension to keep, if any.
 * @param {unknown} value Entry stored under `key`.
 * @param {Record<string, unknown>} entries Every entry of the manifest.
 * @returns {string} POSIX-style path, relative to the tree root.
 */
function toRelativePath(key, used, extension, value, entries) {
  const segments = key
    .split('/')
    .map((segment) => sanitizeSegment(segment))
    .filter((segment) => segment.length > 0);

  if (segments.length === 0) segments.push('_');

  const base = segments.join('/');
  const suffix =
    typeof extension === 'function' ? extension(key, value, entries) : (extension ?? '');
  let relative = `${base}${suffix}.json`;
  let counter = 1;

  while (used.has(relative)) {
    relative = `${base}~${counter}${suffix}.json`;
    counter += 1;
  }

  used.add(relative);
  return relative;
}

/**
 * Summary of a completed {@link writeManifestTree} run.
 *
 * @typedef {object} ManifestTreeIndex
 * @property {number} count Number of entries written.
 * @property {Record<string, string>} files Original key to relative file path.
 */

/**
 * Options accepted by {@link writeManifestTree}.
 *
 * @typedef {object} ManifestWriteOptions
 * @property {boolean} [minify] When `true`, JSON is written without whitespace.
 * @property {ManifestExtension | string} [extension] Original extension to keep
 *   in the file name, so `Alien` becomes `Alien.Background.json`.
 */

/**
 * Serialises `value` as JSON, optionally minified.
 *
 * @param {unknown} value Value to serialise.
 * @param {boolean} minify When `true`, omit indentation.
 * @returns {string} Serialised JSON.
 */
function serialize(value, minify) {
  return minify ? JSON.stringify(value) : `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * Writes every entry of `entries` below `rootDir`, using the key as a folder
 * path. The folder is recreated from scratch so a removed entry never leaves a
 * stale file behind.
 *
 * @param {string} rootDir Absolute path of the tree root (e.g. `data/backgrounds`).
 * @param {Record<string, unknown>} entries Manifest keyed by location path.
 * @param {ManifestWriteOptions} [options] Serialisation options.
 * @returns {Promise<ManifestTreeIndex>} Number of files and their paths.
 */
export async function writeManifestTree(rootDir, entries, options = {}) {
  if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) {
    throw new TypeError('writeManifestTree: "entries" must be an object.');
  }

  const minify = options.minify === true;

  await rm(rootDir, { recursive: true, force: true });
  await mkdir(rootDir, { recursive: true });

  const used = new Set();
  /**
   * Original key to relative file path.
   *
   * @type {Record<string, string>}
   */
  const files = {};

  for (const key of Object.keys(entries).sort()) {
    const relative = toRelativePath(key, used, options.extension, entries[key], entries);
    const target = join(rootDir, ...relative.split('/'));

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, serialize(entries[key], minify), 'utf8');

    files[key] = relative;
  }

  return { count: Object.keys(files).length, files };
}

/**
 * Writes the index of a builder folder to `data/<name>.json`.
 *
 * The index maps every manifest key to the file (relative to the folder) that
 * holds it, so a consumer can resolve a key to a path without walking the tree.
 * It reuses the location of the flat `<name>.json` manifest written by older
 * builds, which the tree layout replaced with the `<name>/` folder.
 *
 * @param {string} dataDir Absolute path to the `data` folder.
 * @param {string} name Builder folder name (e.g. `backgrounds`).
 * @param {Record<string, string>} files Map of manifest key to relative file path.
 * @param {ManifestWriteOptions} [options] Serialisation options.
 * @returns {Promise<void>} Resolves once the index is written.
 */
export async function writeManifestIndex(dataDir, name, files, options = {}) {
  /**
   * Sorted manifest key to relative file path.
   *
   * @type {Record<string, string>}
   */
  const index = {};
  for (const key of Object.keys(files).sort()) {
    index[key] = files[key];
  }

  const target = join(dataDir, `${name}.json`);
  await writeFile(target, serialize(index, options.minify === true), 'utf8');
}
