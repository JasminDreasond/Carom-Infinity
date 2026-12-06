import { mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Manifests are plain objects keyed by a location path (for example
 * `Environments/Alien/Alien`). Writing them as a single JSON file makes the
 * `dump/data` folder hard to browse and impossible to diff, so every entry is
 * split into its own file, mirroring the key path as folders:
 *
 * ```
 * dump/data/backgrounds/Environments/Alien/Alien.json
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
 * Turns a single path segment into a safe file name.
 *
 * @param {string} segment
 * @returns {string}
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
 * @param {string} key
 * @param {Set<string>} used Paths already handed out, used to break collisions.
 * @returns {string} POSIX-style path, relative to the tree root.
 */
function toRelativePath(key, used) {
  const segments = key
    .split('/')
    .map((segment) => sanitizeSegment(segment))
    .filter((segment) => segment.length > 0);

  if (segments.length === 0) segments.push('_');

  const base = segments.join('/');
  let relative = `${base}.json`;
  let counter = 1;

  while (used.has(relative)) {
    relative = `${base}~${counter}.json`;
    counter += 1;
  }

  used.add(relative);
  return relative;
}

/**
 * @typedef {object} ManifestTreeIndex
 * @property {number} count Number of entries written.
 * @property {Record<string, string>} files Original key to relative file path.
 */

/**
 * Writes every entry of `entries` below `rootDir`, using the key as a folder
 * path. The folder is recreated from scratch so a removed entry never leaves a
 * stale file behind.
 *
 * @param {string} rootDir Absolute path of the tree root (e.g. `data/backgrounds`).
 * @param {Record<string, unknown>} entries Manifest keyed by location path.
 * @returns {Promise<ManifestTreeIndex>}
 */
export async function writeManifestTree(rootDir, entries) {
  if (entries === null || typeof entries !== 'object' || Array.isArray(entries)) {
    throw new TypeError('writeManifestTree: "entries" must be an object.');
  }

  await rm(rootDir, { recursive: true, force: true });
  await mkdir(rootDir, { recursive: true });

  const used = new Set();
  /** @type {Record<string, string>} */
  const files = {};

  for (const key of Object.keys(entries).sort()) {
    const relative = toRelativePath(key, used);
    const target = join(rootDir, ...relative.split('/'));

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(entries[key], null, 2)}\n`, 'utf8');

    files[key] = relative;
  }

  return { count: Object.keys(files).length, files };
}

/**
 * Deletes the flat `<name>.json` manifest written by older builds.
 *
 * Earlier versions stored every entry of a builder in a single file
 * (`data/backgrounds.json`). The tree layout replaces it with a folder
 * (`data/backgrounds/`), so the stale file is removed to avoid two sources of
 * truth.
 *
 * @param {string} dataDir Absolute path to the `data` folder.
 * @param {string} name Builder folder name (e.g. `backgrounds`).
 * @returns {Promise<void>}
 */
export async function removeLegacyManifest(dataDir, name) {
  await unlink(join(dataDir, `${name}.json`)).catch(() => {});
}
