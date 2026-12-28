/**
 * Where the player's data lives between sessions, on a server.
 *
 * One JSON document per name, written next to the folder the game was started
 * from. The browser keeps the same documents in `localStorage`; `package.json`
 * picks one or the other with the `browser` condition, so
 * [`Settings`](Settings.js) and the save game are written once.
 *
 * @module api/storage.platform
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * A JSON document per name.
 *
 * Every method is synchronous on purpose: the two implementations
 * (`localStorage` and a file) are, and a caller should not have to await a
 * setting it already has in memory.
 */
export const storage = {
  /**
   * Reads a document.
   *
   * @param {string} name Name of the document.
   * @returns {unknown} The parsed document, or `undefined` when there is none.
   */
  read(name) {
    try {
      return JSON.parse(readFileSync(name, 'utf8'));
    } catch {
      // A missing or corrupt document is not worth failing over: the player
      // loses the settings, not the game.
      return undefined;
    }
  },

  /**
   * Writes a document.
   *
   * @param {string} name Name of the document.
   * @param {unknown} value Value to write.
   * @returns {boolean} Always `true`.
   */
  write(name, value) {
    mkdirSync(dirname(name), { recursive: true });
    writeFileSync(name, `${JSON.stringify(value, null, 2)}\n`, 'utf8');

    return true;
  },

  /**
   * Deletes a document.
   *
   * @param {string} name Name of the document.
   * @returns {void}
   */
  remove(name) {
    rmSync(name, { force: true });
  },
};
