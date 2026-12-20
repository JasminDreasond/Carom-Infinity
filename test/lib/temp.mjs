/**
 * Housekeeping for the `temp/` scratch folder.
 *
 * Every check that needs to write something does it under `temp/`, which is
 * git-ignored. The folder is disposable, so the runner empties it **before** a
 * run (a crashed run must not poison the next one) and **after** it (a green
 * run must leave the tree exactly as it found it).
 *
 * The names are listed here instead of being derived from the filesystem so a
 * stray `rm -rf` can never reach anything outside `temp/`.
 *
 * @module test/lib/temp
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Project root. */
export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Folder every check is allowed to write to. */
export const TEMP = join(ROOT, 'temp');

/**
 * Scratch folders created with {@link tempDir}, removed when the process exits.
 *
 * @type {Set<string>}
 */
const directories = new Set();

/** Whether the `exit` handler was installed. */
let hooked = false;

/**
 * Removes every folder created with {@link tempDir}.
 *
 * @returns {void}
 */
function removeAll() {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }

  directories.clear();
}

/**
 * Creates a scratch folder that is removed when the process exits.
 *
 * `mkdtempSync()` is easy to leak: a check that throws, an early `return` or a
 * `finally` in the wrong place is enough to leave a `carom-*` folder behind on
 * every run. Going through this helper makes the cleanup impossible to forget,
 * whichever way the check ends.
 *
 * @param {string} [prefix] Folder prefix, for the `ls /tmp` reader.
 * @returns {string} Absolute path of the new folder.
 */
export function tempDir(prefix = 'carom-') {
  if (!hooked) {
    hooked = true;

    process.on('exit', removeAll);

    for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
      process.once(signal, () => {
        removeAll();
        process.exit(signal === 'SIGINT' ? 130 : 143);
      });
    }
  }

  const directory = mkdtempSync(join(tmpdir(), prefix));
  directories.add(directory);

  return directory;
}

/**
 * Prefixes of the folders the suite creates.
 *
 * A folder matches when its name is the prefix or starts with `<prefix>-`
 * (the process id, a counter, ...).
 */
export const PREFIXES = Object.freeze([
  'coverage',
  'dump-guard',
  'hash',
  'sandbox',
  'types',
  'types-mods',
]);

/**
 * Decides whether a `temp/` entry belongs to the suite.
 *
 * @param {string} name Entry name, without the `temp/` prefix.
 * @returns {boolean} `true` when the entry can be removed.
 */
export function isTestFolder(name) {
  return PREFIXES.some((prefix) => name === prefix || name.startsWith(`${prefix}-`));
}

/**
 * Removes every scratch folder the suite created.
 *
 * Anything that does not match {@link isTestFolder} is left alone, so a
 * developer can keep a `temp/notes.md` around without losing it.
 *
 * @param {string} [directory] Folder to clean. Defaults to `temp/`.
 * @returns {string[]} Names of the folders that were removed.
 */
export function cleanTemp(directory = TEMP) {
  if (!existsSync(directory)) return [];

  /** @type {string[]} */
  const removed = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isTestFolder(entry.name)) continue;

    rmSync(join(directory, entry.name), { recursive: true, force: true });
    removed.push(entry.name);
  }

  return removed;
}

/**
 * Runs `body` and makes sure `temp/` is clean whatever happens.
 *
 * A `SIGINT` (Ctrl+C) is forwarded to `process.exit()` so the `finally` block
 * runs; without it the scratch tree of an interrupted run would survive.
 *
 * @template T
 * @param {() => T | Promise<T>} body Function to run.
 * @returns {Promise<T>} Whatever `body` returned.
 */
export async function withCleanTemp(body) {
  cleanTemp();

  /**
   * @param {NodeJS.Signals} signal Signal to forward.
   * @returns {void}
   */
  const forward = (signal) => {
    // `process.exit()` skips `finally`, so the scratch tree is removed here.
    cleanTemp();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };

  process.once('SIGINT', forward);
  process.once('SIGTERM', forward);

  try {
    return await body();
  } finally {
    process.off('SIGINT', forward);
    process.off('SIGTERM', forward);
    cleanTemp();
  }
}
