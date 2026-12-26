/**
 * The virtual file system backend for the desktop CLI.
 *
 * The F10 console works on OPFS, which is what a webview can offer. The
 * `--cli` mode of the desktop executable has to read and write the real disk
 * instead, so it swaps the backend for the Tauri file system plugin and mounts
 * it at `/`.
 *
 * @module web/utils/tauri-fs
 */

import { mkdir, readFile, remove, writeFile } from '@tauri-apps/plugin-fs';

/** Backend contract expected by `src/builders/browser/vfs.js`. */
export interface TauriFsBackend {
  /** Writes a file, creating missing parents first. */
  writeFile(path: string, data: Uint8Array): Promise<void>;
  /** Reads a file. */
  readFile(path: string, options?: { encoding?: string } | string): Promise<Uint8Array | string>;
  /** Creates a directory. */
  mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>;
  /** Removes a file or directory. */
  rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>;
  /** Removes a file. */
  unlink(path: string): Promise<void>;
}

/**
 * Converts a virtual POSIX path (`/C:/Games`) into a host path (`C:/Games`).
 *
 * @param virtualPath Path inside the virtual file system.
 * @returns The path understood by the Tauri file system plugin.
 */
export function toHostPath(virtualPath: string): string {
  const normalized = virtualPath.replace(/\\/g, '/');

  return /^\/[A-Za-z]:\//.test(normalized) ? normalized.slice(1) : normalized;
}

/**
 * Converts a host path (`C:\Games` or `/home/me`) into a virtual POSIX path.
 *
 * @param hostPath Path on the host.
 * @returns The path inside the virtual file system.
 */
export function toVirtualPath(hostPath: string): string {
  const normalized = hostPath.replace(/\\/g, '/');

  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

/**
 * Creates the backend backed by `@tauri-apps/plugin-fs`.
 *
 * @returns The backend.
 */
export function createTauriFsBackend(): TauriFsBackend {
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
