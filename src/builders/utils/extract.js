import { mkdir, writeFile, readFile, rm, readdir, copyFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname, basename, resolve, relative } from 'node:path';
import { formatBytes } from 'tiny-essentials/basics/simpleMath';

import { blogger } from '#utils/logger.js';
import { listZipEntries, readZipEntry, restoreZipSignature } from '#builders/zip/zip.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * Summary of an extraction run.
 *
 * @typedef {object} ExtractResult
 * @property {number} assets Number of files written under `extracted/assets`.
 * @property {number} game Number of files written under `extracted/game`.
 * @property {boolean} cached Whether a previous extraction was reused.
 */

/**
 * Files that are either huge, useless, or handled separately.
 *
 * `data.dat` is unpacked into `assets/` and `GLCache` is a regenerable shader
 * cache, so neither belongs in the copy.
 */
const GAME_SKIP_FILES = new Set(['data.dat', 'glcache']);

/**
 * Loose game files (and folders) the CLI actually reads from the install.
 *
 * Only these are copied into `extracted/game`, so the scratch folder never
 * holds a full duplicate of the installation:
 *
 * - `Rounds/` — community level packs (`.RicochetI`, `.Ricochet`,
 *   `.RicochetLW`) that the `ricochet` command and the test suite consume.
 * - `Stats.dat` — the player profile decoded by the `stats` command.
 * - `Levelsets.dat` — the level set cache decoded by the `levelsets` command.
 *
 * Everything else the build needs lives inside `data.dat` and is unpacked into
 * `extracted/assets` instead.
 */
const GAME_ALLOWED_FILES = new Set(['stats.dat', 'levelsets.dat']);

/**
 * Folders (matched case-insensitively at the root of the install) that are
 * copied verbatim into `extracted/game`.
 */
const GAME_ALLOWED_DIRS = new Set(['rounds']);

/**
 * Checks whether an install entry is copied into `extracted/game`.
 *
 * @param {string} name Entry name to test.
 * @returns {boolean} `true` when the entry is copied into `extracted/game`.
 */
function isWantedGameEntry(name) {
  const normalized = name.toLowerCase();
  return GAME_ALLOWED_FILES.has(normalized) || GAME_ALLOWED_DIRS.has(normalized);
}

/**
 * Locates the retail `data.dat` archive inside the game installation.
 *
 * @param {string} gameDir Game installation directory.
 * @returns {string} Absolute path of the archive.
 * @throws {Error} When no `data.dat` can be found.
 */
export function findArchive(gameDir) {
  for (const name of ['data.dat', 'Data.dat', 'DATA.DAT']) {
    const candidate = join(gameDir, name);
    if (existsSync(candidate)) return candidate;
  }

  throw new Error(
    `Could not find "data.dat" inside the game directory: ${gameDir}\n` +
      'Pass --game <path> or set RI_GAME to the game install folder.',
  );
}

/**
 * Rejects archive members that would escape the destination directory.
 *
 * @param {string} name Archive entry name.
 * @returns {string} The normalised POSIX path.
 * @throws {Error} When the entry uses an absolute or traversing path.
 */
function assertSafeEntry(name) {
  const normalized = name.replace(/\\/g, '/');

  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Refusing to extract absolute archive path: ${name}`);
  }

  if (normalized.split('/').includes('..')) {
    throw new Error(`Refusing to extract traversing archive path: ${name}`);
  }

  return normalized;
}

/**
 * Checks whether a directory exists and is not empty.
 *
 * @param {string} dir Directory to inspect.
 * @returns {boolean} `true` when `dir` exists and is not empty.
 */
function isNonEmptyDir(dir) {
  try {
    return readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

/**
 * Unpacks every entry of a ZIP buffer below `targetRoot`.
 *
 * @param {Buffer} buffer Archive bytes, already repaired.
 * @param {string} targetRoot Directory that receives the files.
 * @returns {Promise<{ files: number; bytes: number }>} Number of files and bytes written.
 */
async function unpackZipBuffer(buffer, targetRoot) {
  let files = 0;
  let bytes = 0;

  for (const entry of listZipEntries(buffer)) {
    const relative = assertSafeEntry(entry.name);
    const target = join(targetRoot, relative);

    const data = await readZipEntry(buffer, entry);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);

    files += 1;
    bytes += data.length;
  }

  return { files, bytes };
}

/**
 * Unpacks `data.dat` into `<extracted>/assets`.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {boolean} force When `true`, re-extract even if cached.
 * @returns {Promise<number>} Number of files written (0 when cached).
 */
async function extractAssets(config, force) {
  if (!force && isNonEmptyDir(config.assetsDir)) return 0;

  const archive = findArchive(config.gameDir);
  const buffer = await readFile(archive);

  restoreZipSignature(buffer);

  await rm(config.assetsDir, { recursive: true, force: true });
  await mkdir(config.assetsDir, { recursive: true });

  const { files, bytes } = await unpackZipBuffer(buffer, config.assetsDir);

  const size = formatBytes(bytes, 1);

  blogger.log(`assets: ${files} files (${size.value} ${size.unit}) from ${basename(archive)}.`);

  return files;
}

/**
 * Copies the loose game files the CLI actually reads into `<extracted>/game`.
 *
 * Only the entries in {@link GAME_ALLOWED_DIRS} / {@link GAME_ALLOWED_FILES}
 * are copied, so the scratch folder never becomes a full duplicate of the
 * installation. `data.dat` is unpacked into `assets/` and `GLCache` is a
 * regenerable shader cache, so neither is copied.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {boolean} force When `true`, re-copy even if cached.
 * @returns {Promise<number>} Number of files copied (0 when cached).
 */
async function copyGameFolder(config, force) {
  const source = config.gameDir;
  const target = config.gameOutDir;

  if (resolve(source) === resolve(target)) return 0;
  if (!force && isNonEmptyDir(target)) return 0;

  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });

  let files = 0;

  /**
   * Recursively copies the allow-listed entries.
   *
   * @param {string} dir Absolute directory to walk.
   * @param {boolean} isRoot Whether `dir` is the installation root.
   * @returns {Promise<void>}
   */
  const visit = async (dir, isRoot) => {
    const entries = await readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const name = entry.name.toLowerCase();
      if (GAME_SKIP_FILES.has(name)) continue;

      // Only the allow-listed entries at the installation root are copied, so
      // `extracted/game` never becomes a full copy of the install.
      if (isRoot && !isWantedGameEntry(entry.name)) continue;

      const from = join(dir, entry.name);
      const to = join(target, relative(source, from));

      if (entry.isDirectory()) {
        await mkdir(to, { recursive: true });
        await visit(from, false);
        continue;
      }

      if (!entry.isFile()) continue;

      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      files += 1;
    }
  };

  await visit(source, true);

  blogger.log(`game: ${files} file(s) copied to ${relative(config.root, target)}.`);

  return files;
}

/**
 * Extractions that are currently running, keyed by destination.
 *
 * Two concurrent builds of the same installation (a file watcher, a test
 * runner, an editor task) must not race on the scratch folder: the second call
 * would `rm -rf` the tree the first one is still writing and fail with an
 * `ENOENT` on the next `copyFile()`. Keying the promise by destination makes
 * the second caller await the first and share its result.
 *
 * @type {Map<string, Promise<ExtractResult>>}
 */
const inFlight = new Map();

/**
 * Runs `task` at most once per `key` at a time.
 *
 * @param {string} key Cache key.
 * @param {() => Promise<ExtractResult>} task Work to run.
 * @returns {Promise<ExtractResult>} The result of the first call.
 */
function once(key, task) {
  const running = inFlight.get(key);
  if (running !== undefined) return running;

  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);

  return promise;
}

/**
 * Materialises the game into `<extracted>`:
 *
 * - `<extracted>/assets` — contents of `data.dat`.
 * - `<extracted>/game`   — the loose files the CLI reads (`Rounds/`, `Stats.dat`).
 *
 * `.red` mods are intentionally **not** unpacked here: mod management lives in
 * the standalone `mods` command (`carom-infinity-builder mods`).
 *
 * Concurrent calls that target the same folder share a single extraction.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {{ force?: boolean; assets?: boolean }} [options] Set `assets: false` to
 *   skip unpacking `data.dat` (the test sandbox only needs `extracted/game`).
 * @returns {Promise<ExtractResult>} Number of files written and whether the cache was reused.
 */
export async function extractGameData(config, options = {}) {
  const force = options.force === true;
  const withAssets = options.assets !== false;
  const key = [config.assetsDir, config.gameOutDir, String(force), String(withAssets)].join('\0');

  return once(key, async () => {
    const assets = withAssets ? await extractAssets(config, force) : 0;
    const game = await copyGameFolder(config, force);

    return { assets, game, cached: assets === 0 && game === 0 };
  });
}
