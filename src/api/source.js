import { Buffer } from 'buffer';

import { fs } from '#api/source.platform';
import { listZipEntries, readZipEntry } from '#builders/zip/zip.js';

/**
 * Where the dump lives.
 *
 * The builder produces two shapes of the same tree, and everything downstream
 * reads both the same way:
 *
 * - a **folder** (`dump/`), which is what `npm run build -- --development`
 *   leaves behind;
 * - an **archive** (`r-dump.dat`), which is the same tree zipped.
 *
 * ```js
 * const source = await openSource('dump');
 * const json = JSON.parse(await source.read('data/levels.json'));
 * ```
 *
 * A path is always POSIX and relative to the root of the dump, so
 * `data/levels.json` and `assets/sprites/a.png` mean the same thing whatever
 * the source is.
 *
 * ## The file system is the platform's
 *
 * Nothing here imports `node:fs`. A folder is read through the `fs` object of
 * `source.platform.js`, which is `node:fs/promises` on a server and the origin
 * private file system in a tab: the two are similar enough that
 * {@link FolderSource} is the same class for both.
 *
 * @module api/source
 */

/**
 * One entry of {@link Source#list}.
 *
 * @typedef {object} SourceEntry
 * @property {string} path Path relative to the root of the dump, POSIX separated.
 * @property {number} size Size in bytes, or `-1` when the source does not know.
 */

/**
 * The three calls a folder source makes.
 *
 * `node:fs/promises` and the origin private file system both answer them, so
 * the walk below is written once and the platform only chooses the object.
 *
 * @typedef {object} FileSystem
 * @property {(path: string) => Promise<Uint8Array>} readFile Reads a whole file.
 * @property {(path: string, options: { withFileTypes: true }) => Promise<Array<{ name: string; isDirectory: () => boolean }>>} readdir
 *   Lists a folder.
 * @property {(path: string) => Promise<{ size: number }>} stat Reads the metadata.
 */

/**
 * A tree of files the API can read.
 *
 * @abstract
 */
export class Source {
  /**
   * @param {string} root Absolute path of the folder or archive.
   */
  constructor(root) {
    /** Absolute path of the folder or archive. */
    this.root = root;
  }

  /**
   * Whether the source is backed by an archive.
   *
   * @returns {boolean} `true` for an archive.
   */
  get isArchive() {
    return false;
  }

  /**
   * Reads a file.
   *
   * @param {string} path Path relative to the root, POSIX separated.
   * @returns {Promise<Buffer>} The file contents.
   * @throws {Error} When the file does not exist.
   */
  async read(path) {
    void path;

    throw new Error(`${this.constructor.name} must implement read().`);
  }

  /**
   * Reads a file as UTF-8 text.
   *
   * `TextDecoder` and not `Buffer#toString`: a browser source hands out a
   * `Uint8Array`, and the decoder is the one API both of them have.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<string>} The file contents.
   */
  async text(path) {
    return new TextDecoder().decode(await this.read(path));
  }

  /**
   * Reads and parses a JSON file.
   *
   * @template [T = unknown]
   * @param {string} path Path relative to the root.
   * @returns {Promise<T>} The parsed document.
   */
  async json(path) {
    return JSON.parse(await this.text(path));
  }

  /**
   * Reports whether a file exists.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<boolean>} `true` when it exists.
   */
  async has(path) {
    return (await this.size(path)) >= 0;
  }

  /**
   * Size of a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<number>} The size in bytes, or `-1` when it does not exist.
   */
  async size(path) {
    try {
      return (await this.read(path)).length;
    } catch {
      return -1;
    }
  }

  /**
   * Lists the files below a folder.
   *
   * @param {string} [prefix] Folder to list, POSIX separated.
   * @returns {Promise<SourceEntry[]>} The files, sorted by path.
   */
  async list(prefix = '') {
    void prefix;

    return [];
  }

  /**
   * Releases the file handle, when the source has one.
   *
   * @returns {Promise<void>} Resolves once the source is closed.
   */
  async close() {
    // Nothing to release by default.
  }
}

/**
 * A `dump/` folder.
 *
 * The folder is read through `fs`, which is `node:fs/promises` on a server and
 * the origin private file system in a tab: both answer `readFile`, `readdir`
 * and `stat` the same way, so the walk below is written once.
 */
export class FolderSource extends Source {
  /**
   * @param {string} root Path of the folder, in the file system of `fs`.
   * @param {FileSystem} [fileSystem] File system to read it with.
   */
  constructor(root, fileSystem = fs) {
    super(root);

    /** File system the folder lives in. */
    this.fs = fileSystem;
  }

  /**
   * @returns {false} Always `false`.
   */
  get isArchive() {
    return false;
  }

  /**
   * Reads a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<Buffer>} The file contents.
   * @throws {Error} When the file does not exist.
   */
  async read(path) {
    return /** @type {Buffer} */ (await this.fs.readFile(this.#resolve(path)));
  }

  /**
   * Reads a file, or returns `undefined` instead of throwing.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<Buffer | undefined>} The file contents.
   */
  async tryRead(path) {
    try {
      return await this.read(path);
    } catch {
      return undefined;
    }
  }

  /**
   * Size of a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<number>} The size in bytes, or `-1` when it does not exist.
   */
  async size(path) {
    try {
      return (await this.fs.stat(this.#resolve(path))).size;
    } catch {
      return -1;
    }
  }

  /**
   * Lists the files below a folder.
   *
   * @param {string} [prefix] Folder to list.
   * @returns {Promise<SourceEntry[]>} The files, sorted by path.
   */
  async list(prefix = '') {
    /** @type {SourceEntry[]} */
    const entries = [];

    /**
     * Walks a folder.
     *
     * @param {string} relative Folder to walk, POSIX separated.
     * @returns {Promise<void>} Resolves once the folder was walked.
     */
    const walk = async (relative) => {
      let children;

      try {
        children = await this.fs.readdir(this.#resolve(relative), { withFileTypes: true });
      } catch {
        return;
      }

      for (const child of children) {
        const path = relative.length === 0 ? child.name : `${relative}/${child.name}`;

        if (child.isDirectory()) {
          await walk(path);
          continue;
        }

        entries.push({ path, size: await this.size(path) });
      }
    };

    await walk(prefix.replace(/\/$/, ''));

    return entries.sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Turns a path of the dump into a path of the file system.
   *
   * @param {string} path Path relative to the root, POSIX separated.
   * @returns {string} The absolute path.
   */
  #resolve(path) {
    return this.root.length === 0 ? path : `${this.root.replace(/\/+$/, '')}/${path}`;
  }
}

/**
 * An `r-dump.dat` archive.
 *
 * The whole archive is read once and kept in memory: it is a few hundred
 * megabytes of images, and the alternative is an `open`/`read` per file for a
 * format that has no index of its own.
 */
export class ArchiveSource extends Source {
  /**
   * @param {string} root Absolute path of the archive.
   * @param {Buffer | Uint8Array} buffer Archive bytes.
   */
  constructor(root, buffer) {
    super(root);

    // The desktop window hands the archive over as a `Uint8Array`, and a
    // browser has no `Buffer`: the ZIP reader works on one, so it is built
    // here and never leaks past this line.
    //
    // A view over the same bytes, not a copy: the archive is hundreds of
    // megabytes, and `Buffer.from(uint8Array)` copies all of it on the main
    // thread (and freezes the window while it does).
    const bytes = Buffer.isBuffer(buffer)
      ? buffer
      : buffer instanceof ArrayBuffer
        ? Buffer.from(buffer)
        : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);

    /** Archive bytes. */
    this.buffer = bytes;
    /** File name to entry. */
    this.entries = new Map(listZipEntries(bytes).map((entry) => [entry.name, entry]));
  }

  /**
   * @returns {true} Always `true`.
   */
  get isArchive() {
    return true;
  }

  /**
   * Reads a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<Buffer>} The file contents.
   * @throws {Error} When the file does not exist.
   */
  async read(path) {
    const entry = this.entries.get(path);
    if (entry === undefined) throw new Error(`"${path}" is not in ${this.root}.`);

    return readZipEntry(this.buffer, entry);
  }

  /**
   * Size of a file.
   *
   * @param {string} path Path relative to the root.
   * @returns {Promise<number>} The size in bytes, or `-1` when it does not exist.
   */
  async size(path) {
    return this.entries.get(path)?.uncompressedSize ?? -1;
  }

  /**
   * Lists the files below a folder.
   *
   * @param {string} [prefix] Folder to list.
   * @returns {Promise<SourceEntry[]>} The files, sorted by path.
   */
  async list(prefix = '') {
    const folder = prefix.replace(/\/$/, '');
    const files = [];

    for (const [path, entry] of this.entries) {
      if (folder.length > 0 && !path.startsWith(`${folder}/`)) continue;
      files.push({ path, size: entry.uncompressedSize });
    }

    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Releases the archive.
   *
   * @returns {Promise<void>} Resolves once the archive is released.
   */
  async close() {
    this.entries.clear();
    this.buffer = Buffer.alloc(0);
  }
}

/**
 * Opens a dump, whichever of the two shapes it is.
 *
 * @param {string} path Folder (`dump/`) or archive (`r-dump.dat`).
 * @returns {Promise<Source>} The source.
 * @throws {Error} When `path` is neither a folder nor a readable archive.
 */
export async function openSource(path) {
  let info;

  try {
    info = await fs.stat(path);
  } catch {
    throw new Error(`Cannot open "${path}": no such file or folder.`);
  }

  if (info.isDirectory()) return new FolderSource(path);

  return new ArchiveSource(path, await fs.readFile(path));
}

/**
 * Joins a path the way the manifests write it.
 *
 * @param {...string} parts Parts to join.
 * @returns {string} The POSIX path.
 */
export function joinPath(...parts) {
  const joined = parts
    .filter((part) => part.length > 0)
    .join('/')
    .replace(/\/{2,}/g, '/');

  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
}
