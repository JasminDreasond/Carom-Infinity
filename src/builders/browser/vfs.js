/**
 * The file system the builder writes to when it runs inside the window.
 *
 * The build pipeline is written against `node:fs` / `node:fs/promises` and
 * that is exactly what it still imports in a browser: Vite resolves those
 * specifiers to this module (see `vite.config.ts`). The bytes live in the
 * Origin Private File System through
 * [`TinyOPFSFileSystem`](https://github.com/JasminDreasond/tiny-essentials),
 * which already implements the `node:fs/promises` contract on top of OPFS.
 *
 * The pipeline still calls a few synchronous functions (`readdirSync`,
 * `statSync`, `existsSync`), so a small metadata tree is kept in memory and
 * every write is mirrored into OPFS. Game files are never copied: they are
 * mounted with a loader and read on first access, while everything the build
 * produces (`/extracted`, `/dump` and `r-dump.dat`) is stored in OPFS.
 *
 * @module builders/browser/vfs
 */

import { Buffer } from 'buffer';
import { posix } from 'node:path';

import { createTauriFsBackend } from '#builders/browser/tauri-fs.js';

/**
 * One node of the virtual file system.
 *
 * @typedef {{ type: 'dir', mtimeMs: number, children: Map<string, VNode> }} VirtualDirectory
 * @typedef {{ type: 'file', mtimeMs: number, data: Buffer | null, size: number, loader?: () => Promise<Uint8Array> }} VirtualFile
 * @typedef {VirtualDirectory | VirtualFile} VNode
 */

/**
 * Minimal subset of `node:fs/promises` the builder uses.
 *
 * @typedef {object} VfsBackend
 * @property {(path: string, data: Uint8Array) => Promise<void>} writeFile
 * @property {(path: string, options?: { encoding?: string } | string) => Promise<Uint8Array | string>} readFile
 * @property {(path: string, options?: { recursive?: boolean }) => Promise<unknown>} mkdir
 * @property {(path: string, options?: { recursive?: boolean, force?: boolean }) => Promise<void>} rm
 * @property {(path: string) => Promise<void>} unlink
 */

/**
 * Result of reading a directory entry.
 *
 * @typedef {object} VirtualDirent
 * @property {string} name Entry name, without its parent.
 * @property {() => boolean} isDirectory Whether the entry is a folder.
 * @property {() => boolean} isFile Whether the entry is a file.
 * @property {() => boolean} isSymbolicLink Always `false`, kept for parity with `node:fs`.
 */

/**
 * File handle returned by {@link open}.
 *
 * @typedef {object} VirtualFileHandle
 * @property {(buffer: Uint8Array, offset?: number, length?: number, position?: number | null) => Promise<{ bytesRead: number, buffer: Uint8Array }>} read Read bytes.
 * @property {() => Promise<void>} close Release the handle.
 * @property {() => Promise<ReturnType<typeof statSync>>} stat Metadata of the file.
 */

/** Root of the workspace exposed to the in-game Developer CLI. */
export const WORKSPACE = '/workspace';

/** Default OPFS mount used by the in-game Developer CLI workspace. */
const WORKSPACE_MOUNT = '/carom-build';

/** Root of the tree. Replaced on {@link resetVfs}. */
let root = createDirectory();

/** Folder inside the backend that holds the build. */
let mount = WORKSPACE_MOUNT;

/** @type {Promise<VfsBackend> | undefined} */
let opfsPromise;

/** @type {Promise<typeof import('node:fs/promises')> | undefined} */
let nodeFsPromise;

/**
 * Loads the OPFS backend on first use.
 *
 * @returns {Promise<VfsBackend>} The OPFS backend.
 */
function loadOpfs() {
  if (opfsPromise === undefined) {
    opfsPromise = import('tiny-essentials/libs/fs/plugins/OPFS.js').then(
      (module) => /** @type {VfsBackend} */ (new module.default()),
    );
  }

  return opfsPromise;
}

/**
 * Loads `node:fs/promises` on first use.
 *
 * The specifier is held in a variable so Vite does not try to bundle the
 * Node.js built-in into the browser build: this branch only runs under Node.js.
 *
 * @returns {Promise<typeof import('node:fs/promises')>} The Node.js file system.
 */
function loadNodeFs() {
  if (nodeFsPromise === undefined) {
    const specifier = 'node:fs/promises';
    nodeFsPromise = import(/* @vite-ignore */ specifier);
  }

  return nodeFsPromise;
}

/**
 * Creates the backend that persists files in the origin private file system.
 *
 * @returns {VfsBackend} The OPFS backend.
 */
function createOpfsBackend() {
  return {
    async writeFile(path, data) {
      return (await loadOpfs()).writeFile(path, data);
    },
    async readFile(path, options) {
      return (await loadOpfs()).readFile(path, options);
    },
    async mkdir(path, options) {
      return (await loadOpfs()).mkdir(path, options);
    },
    async rm(path, options) {
      return (await loadOpfs()).rm(path, options);
    },
    async unlink(path) {
      return (await loadOpfs()).unlink(path);
    },
  };
}

/**
 * Creates the backend that persists files with `node:fs/promises`.
 *
 * @returns {VfsBackend} The Node.js backend.
 */
function createNodeFsBackend() {
  return {
    async writeFile(path, data) {
      return (await loadNodeFs()).writeFile(path, data);
    },
    async readFile(path, options) {
      const fs = await loadNodeFs();

      return options === undefined
        ? fs.readFile(path)
        : fs.readFile(
            path,
            /** @type {{ encoding?: BufferEncoding | null } | BufferEncoding} */ (
              /** @type {unknown} */ (options)
            ),
          );
    },
    async mkdir(path, options) {
      return (await loadNodeFs()).mkdir(path, options);
    },
    async rm(path, options) {
      return (await loadNodeFs()).rm(path, options);
    },
    async unlink(path) {
      return (await loadNodeFs()).unlink(path);
    },
  };
}

/**
 * Detects which file system backend the current runtime should use.
 *
 * @returns {'browser' | 'tauri' | 'node'} The platform name.
 */
export function detectVfsPlatform() {
  const scope =
    /** @type {{ isTauri?: unknown; __TAURI_INTERNALS__?: unknown; window?: { isTauri?: unknown } }} */ (
      /** @type {unknown} */ (globalThis)
    );
  const tauri =
    scope.isTauri === true ||
    scope.__TAURI_INTERNALS__ !== undefined ||
    scope.window?.isTauri === true;

  if (tauri) return 'tauri';

  const node =
    typeof window === 'undefined' &&
    typeof process !== 'undefined' &&
    process.versions !== undefined &&
    typeof process.versions.node === 'string';

  return node ? 'node' : 'browser';
}

/**
 * Creates the backend of the current runtime.
 *
 * @param {'browser' | 'tauri' | 'node'} [platform] Runtime override.
 * @returns {VfsBackend} The backend.
 */
export function createDefaultBackend(platform = detectVfsPlatform()) {
  if (platform === 'tauri') return /** @type {VfsBackend} */ (createTauriFsBackend());
  if (platform === 'node') return createNodeFsBackend();

  return createOpfsBackend();
}

/** Backend that stores the build. */
/** @type {VfsBackend} */
let backend = createDefaultBackend();

/** Resolves once the pending reset is done. */
/** @type {Promise<void> | null} */
let ready = null;

/**
 * Creates an empty directory node.
 *
 * @returns {VirtualDirectory} The directory.
 */
function createDirectory() {
  return { type: 'dir', mtimeMs: Date.now(), children: new Map() };
}

/**
 * Builds an `ENOENT` error the way `node:fs` does.
 *
 * @param {string} target Path that was not found.
 * @returns {NodeJS.ErrnoException} The error.
 */
function enoent(target) {
  const error = /** @type {NodeJS.ErrnoException} */ (
    new Error(`ENOENT: no such file or directory, '${target}'`)
  );
  error.code = 'ENOENT';

  return error;
}

/**
 * Builds an `ENOTDIR` error.
 *
 * @param {string} target Path that is not a directory.
 * @returns {NodeJS.ErrnoException} The error.
 */
function enotdir(target) {
  const error = /** @type {NodeJS.ErrnoException} */ (
    new Error(`ENOTDIR: not a directory, '${target}'`)
  );
  error.code = 'ENOTDIR';

  return error;
}

/**
 * Normalises a path into an absolute POSIX path.
 *
 * @param {string} target Path to normalise.
 * @returns {string} The normalised path.
 */
function normalize(target) {
  if (typeof target !== 'string' || target.length === 0) {
    throw new TypeError('vfs: "path" must be a non-empty string.');
  }

  let value = target.replace(/\\/g, '/');
  if (!value.startsWith('/')) value = `/${value}`;

  value = posix.normalize(value);

  if (value.length > 1 && value.endsWith('/')) value = value.slice(0, -1);

  return value;
}

/**
 * Maps a virtual path to the path inside the backend.
 *
 * @param {string} target Normalised virtual path.
 * @returns {string} The backend path.
 */
function toBackend(target) {
  const path = normalize(target);

  if (mount === '/') return path;
  if (path === '/') return mount;

  return `${mount}${path}`;
}

/**
 * Clears the OPFS mount folder once after {@link resetVfs}.
 *
 * A mount of `/` is the host file system of the desktop CLI: it is never
 * cleared.
 *
 * @returns {Promise<void>} Resolves when the backend is ready.
 */
async function ensureReady() {
  if (ready === null) {
    const current = backend;
    const base = mount;

    ready =
      base === '/'
        ? Promise.resolve()
        : (async () => {
            await current.rm(base, { recursive: true, force: true }).catch(() => {});
            await current.mkdir(base, { recursive: true }).catch(() => {});
          })();
  }

  await ready;
}

/**
 * Splits a normalised path into its non-empty segments.
 *
 * @param {string} target Path to split.
 * @returns {string[]} The path segments.
 */
function segments(target) {
  return normalize(target)
    .split('/')
    .filter((part) => part.length > 0);
}

/**
 * Finds a node, if it exists.
 *
 * @param {string} target Path to look up.
 * @returns {VNode | undefined} The node, or `undefined`.
 */
function lookup(target) {
  /** @type {VNode} */
  let node = root;

  for (const part of segments(target)) {
    if (node.type !== 'dir') return undefined;

    const child = node.children.get(part);
    if (child === undefined) return undefined;

    node = child;
  }

  return node;
}

/**
 * Ensures every directory of `target` exists and returns its parent.
 *
 * @param {string} target File path.
 * @returns {{ parent: VirtualDirectory, name: string }} The parent folder and file name.
 */
function parentOf(target) {
  const parts = segments(target);

  if (parts.length === 0) throw enotdir(target);

  const name = /** @type {string} */ (parts.pop());
  let node = root;

  for (const part of parts) {
    let child = node.children.get(part);

    if (child === undefined) {
      child = createDirectory();
      node.children.set(part, child);
    }

    if (child.type !== 'dir') throw enotdir(target);

    node = child;
  }

  return { parent: node, name };
}

/**
 * Converts anything the builders write into a `Buffer`.
 *
 * @param {string | Uint8Array | ArrayBuffer | Buffer} data Bytes to normalise.
 * @param {string} [encoding] Text encoding when `data` is a string.
 * @returns {Buffer} The bytes.
 */
function toBuffer(data, encoding) {
  if (typeof data === 'string') {
    return Buffer.from(data, encoding === 'latin1' || encoding === 'binary' ? 'latin1' : 'utf8');
  }

  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);

  return Buffer.from(/** @type {ArrayLike<number>} */ (data));
}

/**
 * Decodes a buffer according to the `fs` options argument.
 *
 * @param {Buffer} data Bytes to decode.
 * @param {string | { encoding?: BufferEncoding | null } | null | undefined} options Read options.
 * @returns {Buffer | string} The buffer or its decoded text.
 */
function decode(data, options) {
  /** @type {BufferEncoding | null | undefined} */
  const encoding =
    typeof options === 'string'
      ? /** @type {BufferEncoding} */ (options)
      : options !== null && options !== undefined && typeof options === 'object'
        ? options.encoding
        : undefined;

  if (encoding === undefined || encoding === null) return data;

  return data.toString(encoding);
}

/**
 * Reads a node from the backend.
 *
 * @param {string} target Virtual path.
 * @returns {Promise<Buffer>} The file contents.
 */
async function readBackend(target) {
  await ensureReady();

  const data = await backend.readFile(toBackend(target));

  return typeof data === 'string' ? Buffer.from(data) : toBuffer(data);
}

/**
 * Returns the bytes of a node, loading a mounted file on first access.
 *
 * @param {VirtualFile} node File node.
 * @param {string} target Path used in the error message.
 * @returns {Promise<Buffer>} The file contents.
 */
async function load(node, target) {
  if (node.data === null) {
    if (node.loader === undefined) {
      return readBackend(target);
    }

    const bytes = await node.loader();
    node.data = toBuffer(bytes);
    node.size = node.data.length;
    node.loader = undefined;
  }

  return node.data;
}

/**
 * Forgets every file and folder.
 *
 * @param {{ backend?: VfsBackend, mount?: string }} [options] Backend override.
 * @returns {void}
 */
export function resetVfs(options = {}) {
  root = createDirectory();
  ready = null;
  mount = options.mount !== undefined ? normalize(options.mount) : WORKSPACE_MOUNT;
  backend = options.backend ?? createDefaultBackend();
}

/**
 * Mounts a file whose bytes are fetched the first time it is read.
 *
 * @param {string} target Absolute path inside the virtual file system.
 * @param {{ size?: number, loader: () => Promise<Uint8Array> }} options File metadata and loader.
 * @returns {void}
 */
export function mountFile(target, options) {
  const path = normalize(target);
  const { parent, name } = parentOf(path);

  parent.children.set(name, {
    type: 'file',
    mtimeMs: Date.now(),
    data: null,
    size: options.size ?? 0,
    loader: options.loader,
  });
}

/**
 * Registers a file or folder of the host file system in the metadata tree.
 *
 * The bytes are not read: the async functions of this module ask the backend
 * for them when the build opens the file. The desktop CLI uses it to mirror
 * the paths it was given on the command line before running a command.
 *
 * @param {string} target Absolute path inside the virtual file system.
 * @param {{ directory?: boolean, size?: number, mtimeMs?: number }} [options] Entry metadata.
 * @returns {void}
 */
export function registerHostEntry(target, options = {}) {
  const path = normalize(target);

  if (path === '/') return;

  if (options.directory === true) {
    mkdirSync(path, { recursive: true });
    return;
  }

  const { parent, name } = parentOf(path);

  parent.children.set(name, {
    type: 'file',
    mtimeMs: options.mtimeMs ?? Date.now(),
    data: null,
    size: options.size ?? 0,
  });
}

/**
 * Loads a host file into memory so the synchronous API can read it.
 *
 * Only the few files the licence gate reads synchronously need this.
 *
 * @param {string} target File to load.
 * @returns {Promise<void>} Resolves once the file is cached.
 */
export async function preloadFile(target) {
  const path = normalize(target);
  const node = lookup(path);

  if (node === undefined || node.type !== 'file') throw enoent(path);

  const data = await readBackend(path);

  node.data = data;
  node.size = data.length;
}

/**
 * Checks whether a path exists.
 *
 * @param {string} target Path to test.
 * @returns {boolean} `true` when the path exists.
 */
export function existsSync(target) {
  try {
    return lookup(normalize(target)) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Reads a file synchronously.
 *
 * @param {string} target File to read.
 * @param {string | { encoding?: BufferEncoding | null } | null} [options] Encoding.
 * @returns {Buffer | string} The file contents.
 */
export function readFileSync(target, options) {
  const path = normalize(target);
  const node = lookup(path);

  if (node === undefined) throw enoent(path);
  if (node.type === 'dir') throw new Error(`EISDIR: illegal operation on a directory, '${path}'`);

  if (node.data === null) {
    throw new Error(`vfs: "${path}" must be read asynchronously.`);
  }

  return decode(node.data, options);
}

/**
 * Writes a file synchronously, creating any missing parent folder.
 *
 * @param {string} target File to write.
 * @param {string | Uint8Array | ArrayBuffer} data Contents.
 * @param {string} [encoding] Encoding when `data` is a string.
 * @returns {void}
 */
export function writeFileSync(target, data, encoding) {
  const path = normalize(target);
  const { parent, name } = parentOf(path);
  const bytes = toBuffer(data, encoding);

  parent.children.set(name, {
    type: 'file',
    mtimeMs: Date.now(),
    data: bytes,
    size: bytes.length,
  });
}

/**
 * Lists a directory.
 *
 * @param {string} target Directory to read.
 * @param {{ withFileTypes?: boolean } | null} [options] Read options.
 * @returns {Array<string | VirtualDirent>} Entry names or dirents.
 */
export function readdirSync(target, options) {
  const path = normalize(target);
  const node = lookup(path);

  if (node === undefined) throw enoent(path);
  if (node.type !== 'dir') throw enotdir(path);

  return [...node.children.entries()].map(([name, child]) => {
    if (options?.withFileTypes !== true) return name;

    return {
      name,
      isDirectory: () => child.type === 'dir',
      isFile: () => child.type === 'file',
      isSymbolicLink: () => false,
    };
  });
}

/**
 * Returns the metadata of a path.
 *
 * @param {string} target Path to inspect.
 * @returns {{ size: number, mtimeMs: number, isDirectory: () => boolean, isFile: () => boolean, isSymbolicLink: () => boolean }} The metadata.
 */
export function statSync(target) {
  const path = normalize(target);
  const node = lookup(path);

  if (node === undefined) throw enoent(path);

  return {
    size: node.type === 'file' ? (node.data?.length ?? node.size) : 0,
    mtimeMs: node.mtimeMs,
    isDirectory: () => node.type === 'dir',
    isFile: () => node.type === 'file',
    isSymbolicLink: () => false,
  };
}

/**
 * Creates a directory and its parents.
 *
 * @param {string} target Directory to create.
 * @param {{ recursive?: boolean } | null} [options] Creation options.
 * @returns {void}
 */
export function mkdirSync(target, options) {
  const path = normalize(target);
  const existing = lookup(path);

  if (existing !== undefined) {
    if (existing.type === 'dir' || options?.recursive === true) return;
    throw new Error(`EEXIST: file already exists, '${path}'`);
  }

  const { parent, name } = parentOf(path);
  parent.children.set(name, createDirectory());
}

/**
 * Rejects removals outside the workspace when the VFS is serving the in-game
 * Developer CLI. The `--cli` terminal mounts the host file system at `/` and is
 * intentionally unrestricted.
 *
 * @param {string} path Normalised virtual path.
 * @returns {void}
 */
function assertRemovable(path) {
  if (mount !== WORKSPACE_MOUNT) return;
  if (path === WORKSPACE || path.startsWith(`${WORKSPACE}/`)) return;

  throw new Error(`EACCES: refusing to remove '${path}' outside ${WORKSPACE}.`);
}

/**
 * Removes a file or a directory.
 *
 * @param {string} target Path to remove.
 * @param {{ recursive?: boolean, force?: boolean } | null} [options] Removal options.
 * @returns {void}
 */
export function rmSync(target, options) {
  const path = normalize(target);

  assertRemovable(path);

  const node = lookup(path);

  if (node === undefined) {
    if (options?.force === true) return;
    throw enoent(path);
  }

  if (path === '/') {
    root = createDirectory();
    return;
  }

  const { parent, name } = parentOf(path);

  if (node.type === 'dir' && options?.recursive !== true) {
    throw new Error(`EISDIR: illegal operation on a directory, '${path}'`);
  }

  parent.children.delete(name);
}

/**
 * Recursively copies a file or directory.
 *
 * @param {string} source Source path.
 * @param {string} target Destination path.
 * @returns {void}
 */
export function cpSync(source, target) {
  const from = normalize(source);
  const node = lookup(from);

  if (node === undefined) throw enoent(from);

  if (node.type === 'file') {
    writeFileSync(target, readFileSync(from));
    return;
  }

  mkdirSync(target, { recursive: true });

  for (const name of node.children.keys()) {
    cpSync(posix.join(from, name), posix.join(target, name));
  }
}

/**
 * Creates a unique temporary directory.
 *
 * @param {string} prefix Prefix of the folder name.
 * @returns {string} The folder that was created.
 */
export function mkdtempSync(prefix) {
  const folder = `${normalize(prefix).replace(/\/$/, '')}-${Math.random().toString(36).slice(2, 10)}`;

  mkdirSync(folder, { recursive: true });

  return folder;
}

/** @type {Map<number, { data: Buffer, cursor: number }>} */
const descriptors = new Map();
let nextDescriptor = 3;

/**
 * Opens a file and returns a file descriptor.
 *
 * @param {string} target File to open.
 * @returns {number} The descriptor.
 */
export function openSync(target) {
  const data = /** @type {Buffer} */ (readFileSync(target));
  const fd = nextDescriptor;

  nextDescriptor += 1;
  descriptors.set(fd, { data, cursor: 0 });

  return fd;
}

/**
 * Reads bytes from an open descriptor.
 *
 * @param {number} fd Descriptor returned by {@link openSync}.
 * @param {Uint8Array} buffer Destination buffer.
 * @param {number} offset Offset inside `buffer`.
 * @param {number} length Maximum number of bytes to read.
 * @param {number | null} position Offset inside the file.
 * @returns {number} Number of bytes read.
 */
export function readSync(fd, buffer, offset, length, position) {
  const entry = descriptors.get(fd);
  if (entry === undefined) throw new Error(`vfs: bad file descriptor ${fd}.`);

  const start = position ?? entry.cursor;
  const chunk = entry.data.subarray(start, start + length);

  buffer.set(chunk, offset);
  entry.cursor = start + chunk.length;

  return chunk.length;
}

/**
 * Closes an open descriptor.
 *
 * @param {number} fd Descriptor to close.
 * @returns {void}
 */
export function closeSync(fd) {
  descriptors.delete(fd);
}

/**
 * Reads a file.
 *
 * @param {string} target File to read.
 * @param {string | { encoding?: BufferEncoding | null } | null} [options] Encoding.
 * @returns {Promise<Buffer | string>} The file contents.
 */
export async function readFile(target, options) {
  const path = normalize(target);
  const node = lookup(path);

  if (node === undefined) throw enoent(path);
  if (node.type === 'dir') throw new Error(`EISDIR: illegal operation on a directory, '${path}'`);

  return decode(await load(node, path), options);
}

/**
 * Writes a file, creating any missing parent folder.
 *
 * @param {string} target File to write.
 * @param {string | Uint8Array | ArrayBuffer} data Contents.
 * @param {string | { encoding?: BufferEncoding | null } | null} [options] Encoding.
 * @returns {Promise<void>} Resolves once the file is written.
 */
export async function writeFile(target, data, options) {
  const path = normalize(target);
  const encoding = typeof options === 'string' ? options : (options?.encoding ?? undefined);
  const bytes = toBuffer(data, encoding ?? undefined);

  await ensureReady();

  const { parent, name } = parentOf(path);
  const parentPath = posix.dirname(path);

  if (parentPath !== '/') {
    await backend.mkdir(toBackend(parentPath), { recursive: true }).catch(() => {});
  }

  await backend.writeFile(toBackend(path), bytes);

  parent.children.set(name, {
    type: 'file',
    mtimeMs: Date.now(),
    data: null,
    size: bytes.length,
  });
}

/**
 * Lists a directory.
 *
 * @param {string} target Directory to read.
 * @param {{ withFileTypes?: boolean } | null} [options] Read options.
 * @returns {Promise<Array<string | VirtualDirent>>} Entry names or dirents.
 */
export async function readdir(target, options) {
  return readdirSync(target, options);
}

/**
 * Returns the metadata of a path.
 *
 * @param {string} target Path to inspect.
 * @returns {Promise<ReturnType<typeof statSync>>} The metadata.
 */
export async function stat(target) {
  return statSync(target);
}

/**
 * Creates a directory and its parents.
 *
 * @param {string} target Directory to create.
 * @param {{ recursive?: boolean } | null} [options] Creation options.
 * @returns {Promise<void>} Resolves once the directory exists.
 */
export async function mkdir(target, options) {
  const path = normalize(target);

  await ensureReady();
  mkdirSync(path, options);
  await backend.mkdir(toBackend(path), { recursive: true }).catch(() => {});
}

/**
 * Removes a file or a directory.
 *
 * @param {string} target Path to remove.
 * @param {{ recursive?: boolean, force?: boolean } | null} [options] Removal options.
 * @returns {Promise<void>} Resolves once the path is gone.
 */
export async function rm(target, options) {
  const path = normalize(target);

  assertRemovable(path);

  await ensureReady();

  const existed = lookup(path) !== undefined;
  rmSync(path, options);

  if (existed) {
    await backend.rm(toBackend(path), { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Removes a file.
 *
 * @param {string} target File to remove.
 * @returns {Promise<void>} Resolves once the file is gone.
 */
export async function unlink(target) {
  const path = normalize(target);

  assertRemovable(path);

  await ensureReady();

  if (lookup(path) === undefined) throw enoent(path);

  await backend.unlink(toBackend(path));
  rmSync(path, { force: true });
}

/**
 * Copies a file.
 *
 * @param {string} source Source file.
 * @param {string} target Destination file.
 * @returns {Promise<void>} Resolves once the file is written.
 */
export async function copyFile(source, target) {
  const data = /** @type {Buffer} */ (await readFile(source));

  await writeFile(target, data);
}

/**
 * Checks that a path exists.
 *
 * @param {string} target Path to test.
 * @returns {Promise<void>} Resolves when the path exists.
 */
export async function access(target) {
  const path = normalize(target);

  if (lookup(path) === undefined) throw enoent(path);
}

/**
 * Opens a file and returns a small `FileHandle` facade.
 *
 * @param {string} target File to open.
 * @returns {Promise<VirtualFileHandle>} The handle.
 */
export async function open(target) {
  const path = normalize(target);
  const data = /** @type {Buffer} */ (await readFile(path));
  let cursor = 0;

  return {
    async read(buffer, offset = 0, length = buffer.length, position = null) {
      const start = position ?? cursor;
      const chunk = data.subarray(start, start + length);

      buffer.set(chunk, offset);
      cursor = start + chunk.length;

      return { bytesRead: chunk.length, buffer };
    },
    async close() {},
    async stat() {
      return statSync(path);
    },
  };
}

/**
 * Creates a unique temporary directory.
 *
 * @param {string} prefix Prefix of the folder name.
 * @returns {Promise<string>} The folder that was created.
 */
export async function mkdtemp(prefix) {
  const folder = mkdtempSync(prefix);

  await mkdir(folder, { recursive: true });

  return folder;
}
