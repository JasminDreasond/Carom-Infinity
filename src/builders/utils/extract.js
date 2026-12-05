import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { listZipEntries, readZipEntry, restoreZipSignature } from '../zip/zip.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} ExtractResult
 * @property {number} assets Number of files written under `extracted/assets`.
 * @property {number} game Number of files written under `extracted/game`.
 * @property {number} mods Number of `.red` archives unpacked under `extracted/mods`.
 * @property {boolean} cached Whether a previous extraction was reused.
 */

/** Files that are either huge, useless, or handled separately. */
const GAME_SKIP_FILES = new Set(['data.dat', 'glcache']);

/**
 * Locates the retail `data.dat` archive inside the game installation.
 *
 * @param {string} gameDir
 * @returns {string}
 * @throws {Error} When no `data.dat` can be found.
 */
export function findArchive(gameDir) {
  for (const name of ['data.dat', 'Data.dat', 'DATA.DAT']) {
    const candidate = path.join(gameDir, name);
    if (fsSync.existsSync(candidate)) return candidate;
  }

  throw new Error(
    `Could not find "data.dat" inside the game directory: ${gameDir}\n` +
      'Pass --game <path> or set RI_GAME to the game install folder.',
  );
}

/**
 * Rejects archive members that would escape the destination directory.
 *
 * @param {string} name
 * @returns {string}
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
 * @param {string} dir
 * @returns {boolean} `true` when `dir` exists and is not empty.
 */
function isNonEmptyDir(dir) {
  try {
    return fsSync.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

/**
 * Unpacks every entry of a ZIP buffer below `targetRoot`.
 *
 * @param {Buffer} buffer Archive bytes, already repaired.
 * @param {string} targetRoot
 * @returns {Promise<{ files: number; bytes: number }>}
 */
async function unpackZipBuffer(buffer, targetRoot) {
  let files = 0;
  let bytes = 0;

  for (const entry of listZipEntries(buffer)) {
    const relative = assertSafeEntry(entry.name);
    const target = path.join(targetRoot, relative);

    const data = readZipEntry(buffer, entry);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);

    files += 1;
    bytes += data.length;
  }

  return { files, bytes };
}

/**
 * Unpacks `data.dat` into `<extracted>/assets`.
 *
 * @param {BuildConfig} config
 * @param {boolean} force
 * @returns {Promise<number>} Number of files written (0 when cached).
 */
async function extractAssets(config, force) {
  if (!force && isNonEmptyDir(config.assetsDir)) return 0;

  const archive = findArchive(config.gameDir);
  const buffer = await fs.readFile(archive);

  restoreZipSignature(buffer);

  await fs.rm(config.assetsDir, { recursive: true, force: true });
  await fs.mkdir(config.assetsDir, { recursive: true });

  const { files, bytes } = await unpackZipBuffer(buffer, config.assetsDir);

  blogger.log(
    `assets: ${files} files (${(bytes / 1024 / 1024).toFixed(1)} MiB) from ${path.basename(archive)}.`,
  );

  return files;
}

/**
 * Copies the loose game installation into `<extracted>/game`.
 *
 * `data.dat` is skipped because it is unpacked into `assets/`, and `GLCache` is
 * a regenerable shader cache.
 *
 * @param {BuildConfig} config
 * @param {boolean} force
 * @returns {Promise<number>} Number of files copied (0 when cached).
 */
async function copyGameFolder(config, force) {
  const source = config.gameDir;
  const target = config.gameOutDir;

  if (path.resolve(source) === path.resolve(target)) return 0;
  if (!force && isNonEmptyDir(target)) return 0;

  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });

  let files = 0;

  /** @param {string} dir */
  const visit = async (dir) => {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const from = path.join(dir, entry.name);
      const to = path.join(target, path.relative(source, from));

      if (entry.isDirectory()) {
        if (GAME_SKIP_FILES.has(entry.name.toLowerCase())) continue;
        await fs.mkdir(to, { recursive: true });
        await visit(from);
        continue;
      }

      if (!entry.isFile()) continue;
      if (GAME_SKIP_FILES.has(entry.name.toLowerCase())) continue;

      await fs.mkdir(path.dirname(to), { recursive: true });
      await fs.copyFile(from, to);
      files += 1;
    }
  };

  await visit(source);

  blogger.log(`game: ${files} files copied to ${path.relative(config.root, target)}.`);

  return files;
}

/**
 * Unpacks every `.red` mod archive into `<extracted>/mods/<name>`.
 *
 * `.red` files are plain ZIP archives that the retail game overlays on top of
 * its own assets, so they are unpacked verbatim and left for the caller to
 * apply.
 *
 * @param {BuildConfig} config
 * @param {boolean} force
 * @returns {Promise<number>} Number of mods unpacked (0 when cached).
 */
async function extractMods(config, force) {
  if (!force && isNonEmptyDir(config.modsDir)) return 0;

  let names;
  try {
    names = await fs.readdir(config.gameDir);
  } catch {
    return 0;
  }

  const archives = names.filter((name) => name.toLowerCase().endsWith('.red')).sort();
  if (archives.length === 0) return 0;

  await fs.rm(config.modsDir, { recursive: true, force: true });

  let unpacked = 0;

  for (const name of archives) {
    const buffer = await fs.readFile(path.join(config.gameDir, name));

    // Some mods ship as 0-byte placeholders; skip anything that is not a ZIP.
    if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) continue;

    const target = path.join(config.modsDir, path.basename(name, path.extname(name)));
    await fs.mkdir(target, { recursive: true });
    await unpackZipBuffer(buffer, target);
    unpacked += 1;
  }

  blogger.log(`mods: ${unpacked} .red archives unpacked.`);

  return unpacked;
}

/**
 * Materialises the whole game into `<extracted>`:
 *
 * - `<extracted>/assets` — contents of `data.dat`.
 * - `<extracted>/game`   — the loose installation files.
 * - `<extracted>/mods`   — every `.red` archive, unpacked.
 *
 * @param {BuildConfig} config
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<ExtractResult>}
 */
export async function extractGameData(config, options = {}) {
  const force = options.force === true;

  const assets = await extractAssets(config, force);
  const game = await copyGameFolder(config, force);
  const mods = await extractMods(config, force);

  return { assets, game, mods, cached: assets === 0 && game === 0 && mods === 0 };
}
