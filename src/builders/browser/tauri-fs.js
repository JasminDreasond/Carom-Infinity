/**
 * The virtual file system backend for the desktop CLI.
 *
 * The browser tab works on OPFS, which is what a webview can offer. Inside
 * Tauri the file system goes through the Tauri file system plugin instead, so
 * the same virtual file system reads and writes the real disk.
 *
 * @module builders/browser/tauri-fs
 */

import { mkdir, readFile, remove, writeFile } from '@tauri-apps/plugin-fs';

/**
 * Backend contract expected by `src/builders/browser/vfs.js`.
 *
 * @typedef {object} TauriFsBackend
 * @property {(path: string, data: Uint8Array) => Promise<void>} writeFile Writes a file, creating missing parents first.
 * @property {(path: string, options?: { encoding?: string } | string) => Promise<Uint8Array | string>} readFile Reads a file.
 * @property {(path: string, options?: { recursive?: boolean }) => Promise<unknown>} mkdir Creates a directory.
 * @property {(path: string, options?: { recursive?: boolean; force?: boolean }) => Promise<void>} rm Removes a file or directory.
 * @property {(path: string) => Promise<void>} unlink Removes a file.
 */

/**
 * Converts a virtual POSIX path (`/C:/Games`) into a host path (`C:/Games`).
 *
 * @param {string} virtualPath Path inside the virtual file system.
 * @returns {string} The path understood by the Tauri file system plugin.
 */
export function toHostPath(virtualPath) {
  const normalized = virtualPath.replace(/\\/g, '/');

  return /^\/[A-Za-z]:\//.test(normalized) ? normalized.slice(1) : normalized;
}

/**
 * Converts a host path (`C:\Games` or `/home/me`) into a virtual POSIX path.
 *
 * @param {string} hostPath Path on the host.
 * @returns {string} The path inside the virtual file system.
 */
export function toVirtualPath(hostPath) {
  const normalized = hostPath.replace(/\\/g, '/');

  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

/**
 * Creates the backend backed by `@tauri-apps/plugin-fs`.
 *
 * @returns {TauriFsBackend} The backend.
 */
export function createTauriFsBackend() {
  return {
    async readFile(path) {
      return readFile(toHostPath(path));
    },
    async writeFile(path, data) {
      const host = toHostPath(path);
      const slash = host.lastIndexOf('/');
      const parent = slash > 0 ? host.slice(0, slash) : '';

      if (parent.length > 0) await mkdir(parent, { recursive: true }).catch(() => {});

      await writeFile(host, data);
    },
    async mkdir(path, options) {
      return mkdir(toHostPath(path), { recursive: options?.recursive ?? false });
    },
    async rm(path, options) {
      await remove(toHostPath(path), { recursive: options?.recursive ?? false });
    },
    async unlink(path) {
      await remove(toHostPath(path));
    },
  };
}
