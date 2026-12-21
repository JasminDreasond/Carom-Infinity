/**
 * The file system the dump is read from, in a tab.
 *
 * A browser has no `node:fs`, so the dump lives in the origin private file
 * system and is read through the OPFS backend of `tiny-essentials`, which
 * implements the same `readFile`/`readdir`/`stat` contract as
 * `node:fs/promises`. That is what lets
 * [`FolderSource`](source.js) be one class instead of two.
 *
 * The player drops the output of `npm run build` in the origin private file
 * system once; from then on the client reads it like any other folder.
 *
 * @module api/source.platform
 */

import TinyOPFSFileSystem from 'tiny-essentials/libs/fs/plugins/OPFS.js';

/** The file system of the running platform. */
export const fs = new TinyOPFSFileSystem();

/** Whether the dump is read from a real disk. */
export const isNode = false;
