/**
 * Where the player's data lives between sessions, in a tab.
 *
 * `localStorage` and not the origin private file system: the settings and the
 * save are a few kilobytes of JSON that the game reads on every frame, and
 * `TinyLocalStorage` stores them with their type, so a `Map`, a `Date` or a
 * `Set` comes back as one.
 *
 * @module api/storage.platform
 */

import TinyLocalStorage from 'tiny-essentials/libs/storage/TinyLocalStorage.js';

/** The documents of this origin, one key per name. */
const store = new TinyLocalStorage('carom');

/**
 * A JSON document per name.
 *
 * Every method is synchronous on purpose: `localStorage` is, and a caller
 * should not have to await a setting it already has in memory.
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
      if (store.getItem(name) === null) return undefined;

      return store.getJson(name, 'obj') ?? undefined;
    } catch {
      // A document written by an older version is not worth failing over: the
      // player loses the settings, not the game.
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
    store.setJson(name, /** @type {Parameters<typeof store.setJson>[1]} */ (value));

    return true;
  },

  /**
   * Deletes a document.
   *
   * @param {string} name Name of the document.
   * @returns {void}
   */
  remove(name) {
    store.removeItem(name);
  },
};
