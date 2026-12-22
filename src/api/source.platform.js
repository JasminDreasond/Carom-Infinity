/**
 * The file system the dump is read from, on a server.
 *
 * `node:fs/promises` is the reference the rest of the API is written against:
 * [`FolderSource`](source.js) only ever calls `readFile`, `readdir` and
 * `stat`, which is the whole contract a backend has to keep.
 *
 * The browser answers the same three calls with the origin private file
 * system; `package.json` picks one or the other with the `browser` condition,
 * so no module below this one knows which it got.
 *
 * @module api/source.platform
 */

import { readFile, readdir, rm, stat, writeFile as write } from 'node:fs/promises';

/** The file system of the running platform. */
export const fs = { readFile, readdir, stat };

/** Whether the dump is read from a real disk. */
export const isNode = true;

/**
 * Stores a file the player picked.
 *
 * On a server the dump is already a file, so this only exists to keep the
 * browser and the desktop on the same interface.
 *
 * @param {string} path Where to write it.
 * @param {Uint8Array} bytes Contents of the file.
 * @returns {Promise<void>} Resolves once the file is written.
 */
export async function writeFile(path, bytes) {
  await write(path, bytes);
}

/**
 * Deletes a file the player picked.
 *
 * @param {string} path File to delete.
 * @returns {Promise<void>} Resolves once the file is gone.
 */
export async function removeFile(path) {
  await rm(path, { force: true });
}
