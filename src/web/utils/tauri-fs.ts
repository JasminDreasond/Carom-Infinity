/**
 * The virtual file system backend for the desktop CLI.
 *
 * The implementation lives in `src/builders/browser/tauri-fs.js` so the
 * builder and the web shell share the exact same Tauri file system backend.
 *
 * @module web/utils/tauri-fs
 */

export { createTauriFsBackend, toHostPath, toVirtualPath } from '#builders/browser/tauri-fs.js';

export type { TauriFsBackend } from '#builders/browser/tauri-fs.js';
