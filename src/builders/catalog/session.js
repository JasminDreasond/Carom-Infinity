/**
 * Persistent cache of the level catalog.
 *
 * The game fetches the catalog once per launch and keeps the header fields
 * (`SessionID`, `Download URL`, `Submit URL`, `Image URL`, `Rate URL`, …) in
 * memory for the rest of the session. The CLI does the same, except the cache
 * outlives the process: `catalog fetch` is the **only** command that talks to
 * the network, and every other command reads the cached copy.
 *
 * The cache lives in `<root>/.carominfinity/cache/catalog-session.json` and is
 * keyed by `Catalog URL`, so pointing the CLI at another server (or at a local
 * mirror) never mixes the two sessions up.
 *
 * The cache is a file on disk, which means it can be edited, truncated or
 * written by an older version of the CLI. Every read goes through
 * {@link assertValidCatalog}, so nothing downstream has to defend itself
 * against a malformed catalog.
 *
 * @module builders/catalog/session
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { getHeader, parseCatalog, serializeCatalog } from '#builders/utils/catalog.js';
import { assertValidCatalog } from '#builders/catalog/schema.js';
import { CAROM_CACHE_DIR } from '#builders/config.js';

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
 * One cached catalog download.
 *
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
 * On-disk cache of catalog sessions.
 *
 * @typedef {object} SessionStore
 * @property {string} file Absolute path of the cache file.
 * @property {Record<string, CatalogSession>} sessions Cached sessions, keyed by catalog URL.
 */

/**
 * Returns the absolute path of the cache file.
 *
 * @param {string} root Project root.
 * @returns {string} Absolute path of the cache file.
 */
export function sessionFile(root) {
  return join(root, CAROM_CACHE_DIR, 'catalog-session.json');
}

/**
 * Reads the cache, tolerating a missing or corrupted file.
 *
 * @param {string} root Project root.
 * @returns {Promise<SessionStore>} The parsed store, or an empty one.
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
 * Reads a cached session, or `null` when it was never fetched.
 *
 * @param {string} root Project root.
 * @param {string} catalogUrl Catalog the session belongs to.
 * @returns {Promise<CatalogSession | null>} The cached session, if any.
 */
export async function readSession(root, catalogUrl) {
  const store = await readSessionStore(root);
  return store.sessions[catalogUrl] ?? null;
}

/**
 * Reads a cached session or explains how to create one.
 *
 * The cached document is re-validated against the schema on every read: the
 * cache is a file on disk, so it can be edited, truncated or written by an
 * older version of the CLI.
 *
 * @param {string} root Project root.
 * @param {string} catalogUrl Catalog the session belongs to.
 * @param {{ strict?: boolean }} [options] Validation options.
 * @returns {Promise<CatalogSession>} The cached session.
 * @throws {Error} When the catalog was never fetched or is not valid.
 */
export async function requireSession(root, catalogUrl, options = {}) {
  const session = await readSession(root, catalogUrl);

  if (session === null || typeof session.document !== 'string') {
    throw new Error(
      `No cached catalog for ${catalogUrl}\n` + 'Run "carom-infinity-builder catalog fetch" first.',
    );
  }

  assertValidCatalog(sessionCatalog(session), {
    source: `cached catalog ${sessionFile(root)}`,
    strict: options.strict,
  });

  return session;
}

/**
 * Builds a session out of a parsed catalog.
 *
 * @param {import('#builders/utils/catalog.js').Catalog} catalog Parsed catalog.
 * @param {{ catalogUrl: string; document: string; etag?: string; lastModified?: string }} meta Session metadata.
 * @returns {CatalogSession} The new session.
 */
export function createSession(catalog, { catalogUrl, document, etag, lastModified }) {
  /**
   * Cached header fields, keyed by their original name.
   *
   * @type {Record<string, string>}
   */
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
 * The document is validated before it is written, so a corrupted download can
 * never poison the cache.
 *
 * @param {string} root Project root.
 * @param {CatalogSession} session Session to persist.
 * @returns {Promise<string>} Path of the cache file.
 * @throws {Error} When the session does not hold a valid catalog.
 */
export async function writeSession(root, session) {
  assertValidCatalog(sessionCatalog(session), { source: `catalog ${session.catalogUrl}` });

  const store = await readSessionStore(root);
  store.sessions[session.catalogUrl] = session;

  await mkdir(dirname(store.file), { recursive: true });
  await writeFile(store.file, `${JSON.stringify({ sessions: store.sessions }, null, 2)}\n`, 'utf8');

  return store.file;
}

/**
 * Rebuilds the parsed catalog of a cached session.
 *
 * @param {CatalogSession} session Cached session.
 * @returns {import('#builders/utils/catalog.js').Catalog} Parsed catalog.
 */
export function sessionCatalog(session) {
  return parseCatalog(session.document);
}

/**
 * Re-serializes the cached document, so callers never mutate the cache by
 * accident.
 *
 * @param {import('#builders/utils/catalog.js').Catalog} catalog Catalog to serialise.
 * @returns {string} The serialised catalog document.
 */
export function sessionDocument(catalog) {
  return serializeCatalog(catalog);
}
