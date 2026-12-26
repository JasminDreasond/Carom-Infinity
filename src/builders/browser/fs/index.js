/**
 * `node:fs` in the window.
 *
 * The builder only needs a small, synchronous subset of `node:fs`; the rest of
 * the virtual file system lives in [`../vfs.js`](../vfs.js), which is also what
 * the asynchronous module uses.
 *
 * The folder is called `fs/` on purpose: Vite appends `/promises` to the
 * `fs` override, so `node:fs/promises` resolves to `fs/promises.js` next to
 * this file.
 *
 * @module builders/browser/fs
 */

export {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from '../vfs.js';
