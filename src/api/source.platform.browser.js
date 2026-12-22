/**
 * The file system the dump is read from, in a tab.
 *
 * A browser has no `node:fs`, so the dump lives in the origin private file
 * system and is read through the OPFS backend of `tiny-essentials`, which
 * implements the same `readFile`/`readdir`/`stat` contract as
 * `node:fs/promises`. That is what lets [`FolderSource`](source.js) be one
 * class instead of two.
 *
 * The archive is put there once, by the loader in `src/web/utils/dump.ts`, and
 * never leaves the machine: OPFS is per-origin storage, not a server.
 *
 * @module api/source.platform
 */

import TinyOPFSFileSystem from 'tiny-essentials/libs/fs/plugins/OPFS.js';

/** The file system of the running platform. */
export const fs = new TinyOPFSFileSystem();

/** Whether the dump is read from a real disk. */
export const isNode = false;

/**
 * Stores a file the player picked.
 *
 * @param {string} path Where to write it.
 * @param {Uint8Array} bytes Contents of the file.
 * @returns {Promise<void>} Resolves once the file is written.
 */
export async function writeFile(path, bytes) {
  await fs.writeFile(path, bytes);
}

/**
 * Deletes a file the player picked.
 *
 * @param {string} path File to delete.
 * @returns {Promise<void>} Resolves once the file is gone.
 */
export async function removeFile(path) {
  await fs.rm(path, { force: true });
}
