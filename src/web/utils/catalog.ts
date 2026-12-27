/**
 * The catalog URL stored in the desktop app data folder.
 *
 * The game installation ships `data2.dat` with the `Catalog URL` the retail
 * client talks to. The builder extracts it into `catalog.json` inside the app
 * data folder; the client reads it before booting so the web API, the
 * Developer CLI and the `--cli` mode all use the same default as the terminal
 * CLI.
 *
 * @module web/utils/catalog
 */

import { appConfigDir, join } from '@tauri-apps/api/path';
import { mkdir, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';

import { getDefaultCatalogUrl, setDefaultCatalogUrl } from '#api/Catalog.js';
import {
  CATALOG_CONFIG_FILE,
  CATALOG_URL_KEY,
  setStoredCatalogUrl,
} from '#builders/catalog/store.js';
import { logLoad } from '#web/utils/log.js';

/**
 * Path of the catalog configuration inside the app data folder.
 *
 * @returns Resolves with the absolute path of `catalog.json`.
 */
async function configPath(): Promise<string> {
  return join(await appConfigDir(), CATALOG_CONFIG_FILE);
}

/**
 * Reads the catalog URL from the app data folder.
 *
 * @returns The stored URL, or `undefined` when there is none.
 */
export async function readStoredCatalogUrl(): Promise<string | undefined> {
  try {
    const parsed = JSON.parse(await readTextFile(await configPath()));
    const value = parsed?.[CATALOG_URL_KEY];

    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Persists the catalog URL in the app data folder and makes it the default.
 *
 * @param url Catalog URL to store.
 * @returns Resolves once the file is written.
 */
export async function saveStoredCatalogUrl(url: string): Promise<void> {
  const value = url.trim();

  if (value.length === 0) return;

  setStoredCatalogUrl(value);

  if (getDefaultCatalogUrl() === undefined) {
    setDefaultCatalogUrl(value);
  }

  try {
    const directory = await appConfigDir();
    const file = await configPath();
    let document: Record<string, unknown> = {};

    try {
      const parsed = JSON.parse(await readTextFile(file));

      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        document = parsed;
      }
    } catch {
      // A missing or corrupt file is replaced by a fresh document.
    }

    document[CATALOG_URL_KEY] = value;
    await mkdir(directory, { recursive: true });
    await writeTextFile(file, `${JSON.stringify(document, null, 2)}\n`);
    logLoad('catalog: stored default catalog URL', value);
  } catch (error) {
    logLoad('catalog: could not persist the catalog URL', error);
  }
}

/**
 * Loads the stored catalog URL into memory before the client boots.
 *
 * An explicit build-time `__CATALOG_URL__` still wins; the stored value is the
 * default when the build did not configure one.
 *
 * @returns The stored URL, when there is one.
 */
export async function hydrateCatalogUrl(): Promise<string | undefined> {
  const stored = await readStoredCatalogUrl();

  if (stored !== undefined) {
    setStoredCatalogUrl(stored);

    if (getDefaultCatalogUrl() === undefined) {
      setDefaultCatalogUrl(stored);
    }
  }

  return stored;
}
