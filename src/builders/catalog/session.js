/**
 * Persistent cache of the level catalog.
 *
 * The game fetches the catalog once per launch and keeps the header fields
 * (`SessionID`, `Download URL`, `Submit URL`, `Image URL`, `Rate URL`, …) in
 * memory for the rest of the session. The CLI does the same, except the cache
 * outlives the process: `catalog fetch` is the **only** command that talks to
 * the network, and every other command reads the cached copy.
 *
 * The cache lives in `<root>/.cache/catalog-session.json` and is keyed by
 * `Catalog URL`, so pointing the CLI at another server (or at a local mirror)
 * never mixes the two sessions up.
 *
 * @module builders/catalog/session
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { getHeader, parseCatalog, serializeCatalog } from '../utils/catalog.js';

/** Header fields the CLI caches and reuses. */
export const CACHED_FIELDS = Object.freeze([
  'SessionID',
  'Catalog URL',
  'Download URL',
  'Submit URL',
  'Image URL',
  'Rate URL',
  'Can Test PreRelease Levels',
  'Can Apply Star Tags',
  'New Build Message',
]);

/**
 * @typedef {object} CatalogSession
 * @property {string} catalogUrl URL the session was fetched from.
 * @property {string} fetchedAt ISO timestamp of the download.
 * @property {string} [etag] `ETag` of the cached document, when the server sent one.
 * @property {string} [lastModified] `Last-Modified` of the cached document.
 * @property {Record<string, string>} fields Header fields, keyed by their original name.
 * @property {number} entries Number of level sets in the cached catalog.
 * @property {string} document The raw catalog document, exactly as served.
 */

/**
 * @typedef {object} SessionStore
 * @property {string} file Absolute path of the cache file.
 * @property {Record<string, CatalogSession>} sessions Cached sessions, keyed by catalog URL.
 */

/**
 * @param {string} root Project root.
 * @returns {string} Absolute path of the cache file.
 */
export function sessionFile(root) {
  return join(root, '.cache', 'catalog-session.json');
}

/**
 * Reads the cache, tolerating a missing or corrupted file.
 *
 * @param {string} root Project root.
 * @returns {Promise<SessionStore>}
 */
export async function readSessionStore(root) {
  const file = sessionFile(root);

  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'));
    const sessions =
      parsed !== null && typeof parsed === 'object' && typeof parsed.sessions === 'object'
        ? parsed.sessions
        : {};

    return { file, sessions };
  } catch {
    return { file, sessions: {} };
  }
}

/**
 * @param {string} root Project root.
 * @param {string} catalogUrl Catalog the session belongs to.
 * @returns {Promise<CatalogSession | null>}
 */
export async function readSession(root, catalogUrl) {
  const store = await readSessionStore(root);
  return store.sessions[catalogUrl] ?? null;
}

/**
 * Reads a cached session or explains how to create one.
 *
 * @param {string} root Project root.
 * @param {string} catalogUrl Catalog the session belongs to.
 * @returns {Promise<CatalogSession>}
 * @throws {Error} When the catalog was never fetched.
 */
export async function requireSession(root, catalogUrl) {
  const session = await readSession(root, catalogUrl);

  if (session === null || typeof session.document !== 'string') {
    throw new Error(
      `No cached catalog for ${catalogUrl}\n` +
        'Run "carom-infinity-builder catalog fetch" first.',
    );
  }

  return session;
}

/**
 * Builds a session out of a parsed catalog.
 *
 * @param {import('../utils/catalog.js').Catalog} catalog
 * @param {{ catalogUrl: string; document: string; etag?: string; lastModified?: string }} meta
 * @returns {CatalogSession}
 */
export function createSession(catalog, { catalogUrl, document, etag, lastModified }) {
  /** @type {Record<string, string>} */
  const fields = {};

  for (const key of CACHED_FIELDS) {
    const value = getHeader(catalog, key);
    if (value !== undefined) fields[key] = value;
  }

  return {
    catalogUrl,
    fetchedAt: new Date().toISOString(),
    etag,
    lastModified,
    fields,
    entries: catalog.entries.length,
    document,
  };
}

/**
 * Writes a session to the cache, keeping the sessions of other catalogs.
 *
 * @param {string} root Project root.
 * @param {CatalogSession} session
 * @returns {Promise<string>} Path of the cache file.
 */
export async function writeSession(root, session) {
  const store = await readSessionStore(root);
  store.sessions[session.catalogUrl] = session;

  await mkdir(dirname(store.file), { recursive: true });
  await writeFile(store.file, `${JSON.stringify({ sessions: store.sessions }, null, 2)}\n`, 'utf8');

  return store.file;
}

/**
 * Rebuilds the parsed catalog of a cached session.
 *
 * @param {CatalogSession} session
 * @returns {import('../utils/catalog.js').Catalog}
 */
export function sessionCatalog(session) {
  return parseCatalog(session.document);
}

/**
 * Re-serializes the cached document, so callers never mutate the cache by
 * accident.
 *
 * @param {import('../utils/catalog.js').Catalog} catalog
 * @returns {string}
 */
export function sessionDocument(catalog) {
  return serializeCatalog(catalog);
}
