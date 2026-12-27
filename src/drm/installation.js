import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { winePrefixOf } from '#drm/wine.js';

/**
 * A game installation, read-only.
 *
 * Every service in this folder asks the same three questions — *is this file
 * there?*, *what is in it?* and *which platform is this?* — so the answers are
 * collected here, once, and never written back. Nothing in `src/drm/` creates,
 * modifies or deletes a file: the only operations are `readdir`, `stat` and
 * `readFile`.
 *
 * The listing is cached, because a service checks a dozen markers and the
 * folder does not change under our feet.
 *
 * @module drm/Installation
 */
export class Installation {
  /**
   * @param {string} dir Absolute path to the game folder.
   * @param {import('#drm/index.js').InstallationOptions} [options] Platform
   *   overrides, so a test can pretend to be Windows without one.
   */
  constructor(dir, options = {}) {
    const folderOnly = options.folderOnly === true;

    /** Absolute path to the game folder. */
    this.dir = dir;
    /** `process.platform` of the machine running the build. */
    this.platform = options.platform ?? (folderOnly ? 'browser' : process.platform);
    /** Environment the build runs in. */
    this.env = options.env ?? process.env;
    /** Home directory of the player, used to find the per-user receipts. */
    this.home = options.home ?? (folderOnly ? '' : homedir());
    /**
     * Wine prefix the game was installed into, when there is one. A copy
     * installed by the Windows installer and dumped from Linux keeps its
     * registry in the prefix, so this is what makes the registry readable
     * without Windows.
     *
     * @type {string | null}
     */
    this.prefix = folderOnly ? null : (options.prefix ?? winePrefixOf(dir, this.env));
    /**
     * Folder contents, keyed by lower-case name. `null` until the first look.
     *
     * @type {Map<string, string> | null}
     */
    this.index = null;
  }

  /**
   * Every entry of the folder, keyed by its lower-case name.
   *
   * @returns {Map<string, string>} Lower-case name to the name on disk.
   */
  get entries() {
    if (this.index !== null) return this.index;

    /** @type {Map<string, string>} */
    const index = new Map();

    try {
      for (const name of readdirSync(this.dir)) index.set(name.toLowerCase(), name);
    } catch {
      // An unreadable folder is an empty one: `assertConfig()` already told the
      // user when `--game` points nowhere, and a build that cannot read the
      // folder fails later with a much better message than this could give.
    }

    this.index = index;

    return index;
  }

  /**
   * The folder contents, with the original casing.
   *
   * @returns {string[]} One entry per file or folder.
   */
  names() {
    return [...this.entries.values()];
  }

  /**
   * Whether the folder holds an entry with this name, whatever its casing.
   *
   * @param {string} name Name to look for.
   * @returns {boolean} `true` when it is there.
   */
  has(name) {
    return this.entries.has(name.toLowerCase());
  }

  /**
   * The entries whose name matches a pattern.
   *
   * @param {RegExp} pattern Pattern to match against the name.
   * @returns {string[]} The matching names, as they are on disk.
   */
  find(pattern) {
    return this.names().filter((name) => pattern.test(name));
  }

  /**
   * Whether an entry is a directory.
   *
   * @param {string} name Name to look for.
   * @returns {boolean} `true` when it is there and is a folder.
   */
  isDirectory(name) {
    const actual = this.entries.get(name.toLowerCase());

    if (actual === undefined) return false;

    try {
      return statSync(join(this.dir, actual)).isDirectory();
    } catch {
      return false;
    }
  }

  /**
   * Whether an entry is a regular file.
   *
   * @param {string} name Name to look for.
   * @returns {boolean} `true` when it is there and is a file.
   */
  isFile(name) {
    const actual = this.entries.get(name.toLowerCase());

    if (actual === undefined) return false;

    try {
      return statSync(join(this.dir, actual)).isFile();
    } catch {
      return false;
    }
  }

  /**
   * Reads an entry as text.
   *
   * The encoding is `latin1` on purpose: the files read here are receipts and
   * manifests, they are never re-encoded, and `latin1` maps every byte to one
   * character, so a binary file cannot throw and the markers below are ASCII.
   *
   * @param {string} name Name to read.
   * @returns {string | null} The contents, or `null` when it cannot be read.
   */
  read(name) {
    const actual = this.entries.get(name.toLowerCase());

    if (actual === undefined) return null;

    try {
      return readFileSync(join(this.dir, actual), 'latin1');
    } catch {
      return null;
    }
  }
}
