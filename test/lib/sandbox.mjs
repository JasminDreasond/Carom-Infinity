/**
 * Throw-away sandbox used by the round-trip checks.
 *
 * Every run rebuilds `temp/sandbox/` from scratch, using the game folder from
 * `ricochet.config.json` as the only source of truth:
 *
 * ```
 * temp/sandbox/
 *   extracted/
 *     assets/             data.dat, unpacked by the regular build pipeline
 *     game/               Rounds/ + Stats.dat (only what the CLI reads)
 *   mods/<name>/          every `.red` archive, unpacked
 * ```
 *
 * The tree is produced by the same `extractGameData()` the build uses, so the
 * tests exercise the real extraction path (including the `extracted/game`
 * allow-list) instead of a hand-rolled copy. The sandbox is always removed by
 * {@link disposeSandbox}, so a failing test never leaves gigabytes behind.
 *
 * @module test/lib/sandbox
 */
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../../src/builders/config.js';
import { extractGameData } from '../../src/builders/utils/extract.js';
import { captureConsole } from './console.mjs';
import { extractMod, findMods } from '../../src/builders/mods/mods.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Root of the throw-away tree. Recreated by {@link createSandbox}. */
/**
 * Root of the throw-away tree.
 *
 * The process id keeps two suites (or two terminals) from deleting each
 * other's files, which used to show up as a handful of unrelated failures in
 * whichever run finished second.
 */
export const SANDBOX_ROOT = join(ROOT, `temp/sandbox-${process.pid}`);

/**
 * @typedef {object} Sandbox
 * @property {string} root Absolute path of the sandbox root.
 * @property {string} gameDir Absolute path of the extracted game folder.
 * @property {string} extractedDir Absolute path of the extracted tree.
 * @property {string} modsDir Absolute path of the unpacked `.red` archives.
 * @property {string} roundsDir Absolute path of the extracted `Rounds/` folder.
 * @property {string} statsFile Absolute path of the extracted `Stats.dat`.
 * @property {number} mods Number of `.red` archives unpacked into `modsDir`.
 * @property {import('../../src/builders/config.js').BuildConfig} config Build config pointing at the sandbox.
 */

/**
 * @param {string} target
 * @returns {Promise<boolean>} `true` when `target` exists and is a directory.
 */
async function isDirectory(target) {
  const stats = await stat(target).catch(() => null);
  return stats !== null && stats.isDirectory();
}

/**
 * Unpacks every `.red` archive found in `gameDir` into `modsDir`.
 *
 * The retail archives are plain ZIP files, so they are unpacked verbatim. Files
 * that are not valid ZIP archives (0-byte placeholders) are skipped.
 *
 * @param {string} gameDir Installation that holds the `.red` files.
 * @param {string} modsDir Destination folder.
 * @returns {Promise<number>} Number of archives unpacked.
 */
async function unpackMods(gameDir, modsDir) {
  const archives = findMods(gameDir);
  if (archives.length === 0) return 0;

  await mkdir(modsDir, { recursive: true });

  let unpacked = 0;

  for (const archive of archives) {
    const name = archive.slice(archive.lastIndexOf('/') + 1).replace(/\.red$/i, '');
    const target = join(modsDir, name);

    try {
      await extractMod(archive, target);
      unpacked += 1;
    } catch {
      // 0-byte placeholders and other non-ZIP files are expected.
    }
  }

  return unpacked;
}

/**
 * Builds a fresh sandbox from the configured game installation.
 *
 * The previous sandbox is deleted first, so every run starts from a clean tree.
 * The game files are produced by the regular extraction pipeline, which copies
 * only the loose files the CLI reads (`Rounds/` and `Stats.dat`).
 *
 * @param {{ mods?: boolean }} [options] Set `mods: false` to skip `.red` extraction.
 * @returns {Promise<Sandbox>} Handle to the sandbox, ready to be disposed.
 * @throws {Error} When the game folder is not configured or does not exist.
 */
export async function createSandbox(options = {}) {
  const config = resolveConfig({});

  if (!(await isDirectory(config.gameDir))) {
    throw new Error(`Game directory not found: ${config.gameDir}`);
  }

  await rm(SANDBOX_ROOT, { recursive: true, force: true });

  const extractedDir = join(SANDBOX_ROOT, 'extracted');
  const modsDir = join(SANDBOX_ROOT, 'mods');

  /** @type {import('../../src/builders/config.js').BuildConfig} */
  const sandboxConfig = {
    ...config,
    root: SANDBOX_ROOT,
    extractedDir,
    assetsDir: join(extractedDir, 'assets'),
    gameOutDir: join(extractedDir, 'game'),
    dumpDir: join(SANDBOX_ROOT, 'dump'),
    outDir: join(SANDBOX_ROOT, 'dump/assets'),
    dataDir: join(SANDBOX_ROOT, 'dump/data'),
    archiveFile: join(SANDBOX_ROOT, 'r-dump.dat'),
    shouldExtract: true,
    clean: false,
  };

  // Run the regular extraction against the sandbox: `extracted/game` receives
  // only the loose files the CLI reads (`Rounds/` and `Stats.dat`). The
  // `data.dat` payload is not needed here, so it is skipped.
  await captureConsole(() => extractGameData(sandboxConfig, { force: true, assets: false }));

  const mods = options.mods === false ? 0 : await unpackMods(config.gameDir, modsDir);

  return {
    root: SANDBOX_ROOT,
    gameDir: sandboxConfig.gameOutDir,
    extractedDir,
    modsDir,
    roundsDir: join(sandboxConfig.gameOutDir, 'Rounds'),
    statsFile: join(sandboxConfig.gameOutDir, 'Stats.dat'),
    mods,
    config: sandboxConfig,
  };
}

/**
 * Deletes the sandbox and everything inside it.
 *
 * @returns {Promise<void>}
 */
export async function disposeSandbox() {
  await rm(SANDBOX_ROOT, { recursive: true, force: true });
}
