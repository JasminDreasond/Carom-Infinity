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

import { readFile, readdir, stat } from 'node:fs/promises';

/** The file system of the running platform. */
export const fs = { readFile, readdir, stat };

/** Whether the dump is read from a real disk. */
export const isNode = true;
