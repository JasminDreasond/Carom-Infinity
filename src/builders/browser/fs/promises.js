/**
 * `node:fs/promises` in the window.
 *
 * Every function is backed by the virtual file system in
 * [`../vfs.js`](../vfs.js), so the build pipeline does not know whether it is
 * running on a server or in a webview.
 *
 * @module builders/browser/fs/promises
 */

export {
  access,
  copyFile,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
  writeFile,
} from '../vfs.js';
