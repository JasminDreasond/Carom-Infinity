import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import {
  CATALOG_CONFIG_FILE,
  CATALOG_URL_KEY,
  parseData2CatalogUrl,
  setStoredCatalogUrl,
} from '#builders/catalog/store.js';

/** Identifier of the desktop application, matching `src-tauri/tauri.conf.json`. */
export const APP_IDENTIFIER = 'com.jasmindreasond.carom-infinity';

/**
 * Resolves the application data folder of the desktop build.
 *
 * This mirrors Tauri's `app_config_dir()` so the Node CLI and the window read
 * and write the same `catalog.json`. `RI_APP_DATA_DIR` overrides the folder,
 * which is what the test-suite uses to stay out of the real user profile.
 *
 * @param {{ env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string, dir?: string }} [options]
 *   Resolution overrides.
 * @returns {string} Absolute path of the application data folder.
 */
export function appDataDir(options = {}) {
  if (typeof options.dir === 'string' && options.dir.length > 0) {
    return resolve(options.dir);
  }

  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.home ?? env.HOME ?? env.USERPROFILE ?? homedir();

  if (typeof env.RI_APP_DATA_DIR === 'string' && env.RI_APP_DATA_DIR.length > 0) {
    return resolve(env.RI_APP_DATA_DIR);
  }

  if (platform === 'win32') {
    const base =
      typeof env.APPDATA === 'string' && env.APPDATA.length > 0
        ? env.APPDATA
        : join(home, 'AppData', 'Roaming');

    return join(base, APP_IDENTIFIER);
  }

  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', APP_IDENTIFIER);
  }

  const configHome =
    typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.length > 0
      ? env.XDG_CONFIG_HOME
      : join(home, '.config');

  return join(configHome, APP_IDENTIFIER);
}

/**
 * Path of the catalog configuration inside the app data folder.
 *
 * @param {{ env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string, dir?: string }} [options]
 *   Resolution overrides.
 * @returns {string} Absolute path of `catalog.json`.
 */
export function catalogConfigPath(options = {}) {
  return join(appDataDir(options), CATALOG_CONFIG_FILE);
}

/**
 * Reads the stored catalog URL from the app data folder.
 *
 * @param {{ env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string, dir?: string }} [options]
 *   Resolution overrides.
 * @returns {string | undefined} The stored URL, when there is one.
 */
export function readStoredCatalogUrl(options = {}) {
  try {
    const raw = readFileSync(catalogConfigPath(options), 'utf8');
    const parsed = JSON.parse(raw);
    const value = parsed?.[CATALOG_URL_KEY];

    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Persists the catalog URL in the app data folder.
 *
 * @param {string} url Catalog URL to store.
 * @param {{ env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string, dir?: string }} [options]
 *   Resolution overrides.
 * @returns {string} Path of the file that was written.
 */
export function writeStoredCatalogUrl(url, options = {}) {
  const value = typeof url === 'string' ? url.trim() : '';

  if (value.length === 0) {
    throw new TypeError('writeStoredCatalogUrl: "url" must be a non-empty string.');
  }

  const file = catalogConfigPath(options);
  /** @type {Record<string, any>} */
  let document = {};

  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      document = parsed;
    }
  } catch {
    // A missing or corrupt file is replaced by a fresh document.
  }

  document[CATALOG_URL_KEY] = value;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  setStoredCatalogUrl(value);

  return file;
}

/**
 * Reads `Catalog URL` from `<gameDir>/data2.dat`.
 *
 * @param {string} gameDir Folder of the game installation.
 * @returns {string | undefined} The catalog URL, when the file defines one.
 */
export function readData2CatalogUrl(gameDir) {
  if (typeof gameDir !== 'string' || gameDir.length === 0) return undefined;

  for (const name of ['data2.dat', 'Data2.dat']) {
    const file = join(gameDir, name);
    if (!existsSync(file)) continue;

    try {
      const url = parseData2CatalogUrl(readFileSync(file, 'utf8'));
      if (url !== undefined) return url;
    } catch {
      // Try the next spelling; a missing file is not an error.
    }
  }

  return undefined;
}

/**
 * Reads `Catalog URL` from the game folder and stores it in the app data folder.
 *
 * @param {string} gameDir Folder of the game installation.
 * @param {{ env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, home?: string, dir?: string, persist?: boolean }} [options]
 *   Resolution overrides.
 * @returns {string | undefined} The catalog URL that was found, if any.
 */
export function storeCatalogUrlFromData2(gameDir, options = {}) {
  const url = readData2CatalogUrl(gameDir);

  if (url === undefined) return undefined;

  setStoredCatalogUrl(url);
  if (options.persist !== false) writeStoredCatalogUrl(url, options);

  return url;
}
