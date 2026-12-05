import { access } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { join, relative, sep, posix } from 'node:path';

/**
 * Recursively lists every file below `rootDir` in deterministic (alphabetical) order.
 *
 * @param {string} rootDir Absolute directory to walk.
 * @returns {string[]} Absolute file paths. Empty when `rootDir` does not exist.
 */
export function walkFiles(rootDir) {
  if (typeof rootDir !== 'string' || rootDir.length === 0) {
    throw new TypeError('walkFiles: "rootDir" must be a non-empty string.');
  }

  /** @type {string[]} */
  const results = [];

  /**
   * @param {string} dir
   * @returns {void}
   */
  const visit = (dir) => {
    /** @type {import('node:fs').Dirent[]} */
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
      throw error;
    }

    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  };

  visit(rootDir);
  return results;
}

/**
 * @param {string} target
 * @returns {Promise<boolean>}
 */
export async function fileExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts an absolute path into a POSIX-style relative path.
 *
 * @param {string} from Base directory.
 * @param {string} to Target path.
 * @returns {string} Forward-slash separated relative path.
 */
export function toPosixRelative(from, to) {
  return relative(from, to).split(sep).join('/');
}

/**
 * Removes the extension from a POSIX-style path.
 *
 * @param {string} value
 * @returns {string}
 */
export function stripExtension(value) {
  const ext = posix.extname(value);
  return ext.length > 0 ? value.slice(0, -ext.length) : value;
}
