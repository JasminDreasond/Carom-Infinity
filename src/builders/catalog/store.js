/**
 * Small, platform-free helpers shared by the Node CLI and the browser bundle.
 *
 * The app data folder is resolved twice (once by the Node builder and once by
 * the Tauri shell), so the file name and the key live here instead of being
 * duplicated. Nothing in this module may import a Node built-in: it is part of
 * the main web bundle.
 *
 * @module builders/catalog/store
 */

/** File written inside the app data folder. */
export const CATALOG_CONFIG_FILE = 'catalog.json';

/** Key of the catalog URL inside {@link CATALOG_CONFIG_FILE}. */
export const CATALOG_URL_KEY = 'catalog_url';

/**
 * Last catalog URL loaded from, or stored in, the app data folder.
 *
 * @type {string | undefined}
 */
let storedCatalogUrl;

/**
 * Extracts `Catalog URL` from the contents of `data2.dat`.
 *
 * The file is an INI-like document with a `[Channel]` section. Only the key
 * matters here, so unknown sections and comments are ignored and the key is
 * matched case-insensitively.
 *
 * @param {string} text Contents of `data2.dat`.
 * @returns {string | undefined} The URL, or `undefined` when it is missing.
 */
export function parseData2CatalogUrl(text) {
  if (typeof text !== 'string' || text.length === 0) return undefined;

  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.length === 0 || line.startsWith(';') || line.startsWith('#')) continue;

    const separator = line.indexOf('=');
    if (separator === -1) continue;

    const key = line.slice(0, separator).trim().toLowerCase();
    if (key !== 'catalog url') continue;

    const value = line
      .slice(separator + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
      .trim();

    if (value.length > 0) return value;
  }

  return undefined;
}

/**
 * Returns the catalog URL currently held in memory.
 *
 * @returns {string | undefined} The URL, when one was loaded or stored.
 */
export function getStoredCatalogUrl() {
  return storedCatalogUrl;
}

/**
 * Updates the in-memory catalog URL.
 *
 * @param {string | null | undefined} url URL to remember, or a falsy value to forget it.
 * @returns {string | undefined} The value that was stored.
 */
export function setStoredCatalogUrl(url) {
  const value = typeof url === 'string' ? url.trim() : '';

  storedCatalogUrl = value.length === 0 ? undefined : value;

  return storedCatalogUrl;
}
