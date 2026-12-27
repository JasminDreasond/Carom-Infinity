#!/usr/bin/env node
/**
 * Exercises the level-server client and the on-disk catalog session cache.
 *
 * A throw-away HTTP server stands in for the gateway, so the check proves the
 * real request/response cycle (headers, redirects, multipart upload, CSV body)
 * without leaving the machine. The session cache is written to a temp folder.
 *
 * @module test/catalog-client
 */
import { createServer } from 'node:http';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_TIMEOUT,
  buildRatingsCsv,
  downloadLevelSet,
  fetchCatalog,
  parseWebResponse,
  resolveDownloadUrl,
  submitLevelSet,
  syncRatings,
} from '../src/builders/catalog/client.js';
import {
  CACHED_FIELDS,
  createSession,
  readSession,
  readSessionStore,
  requireSession,
  sessionCatalog,
  sessionDocument,
  sessionFile,
  writeSession,
} from '../src/builders/catalog/session.js';
import { CATALOG_COLUMN_NAMES } from '../src/builders/catalog/schema.js';
import { parseCatalog } from '../src/builders/utils/catalog.js';
import { GAME_USER_AGENT, VERSION } from '../src/utils/version.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/**
 * Builds a minimal, schema-valid catalog document.
 *
 * @param {string} base Base URL of the fake server.
 * @returns {string} The document.
 */
function buildDocument(base) {
  const row = {
    id: '1',
    name: 'Reflexive B Sides',
    rounds: '26',
    author: 'Reflexive',
    date: '2004-04-22',
    featured: '0',
    gameversion: '2',
    prerelease: '0',
    required_build: '',
    imageurl: 'images/ReflexiveBSides.jpg',
    rating: '4.1',
    downloads: '40635',
    description: 'Bonus rounds',
    tags: 'Reflexive;Classic',
    overall_rating: '11.1',
    overall_ratings: '755',
    fun_rating: '11.4',
    fun_ratings: '653',
    graphics_rating: '11.2',
    graphics_ratings: '647',
    also_like: '14576;14577',
  };

  return [
    'CCatalogWebResponse',
    '{',
    '  Success=1',
    '  SessionID=343882',
    `  Catalog URL=${base}/catalog.php`,
    `  Download URL=${base}/download.php?File=downloads/raw/`,
    `  Submit URL=${base}/submit.php`,
    `  Image URL=${base}/`,
    `  Rate URL=${base}/rate.php`,
    '  Can Test PreRelease Levels=',
    '  Can Apply Star Tags=',
    '  New Build Message=Hello',
    '}',
    CATALOG_COLUMN_NAMES.join(','),
    CATALOG_COLUMN_NAMES.map((name) => row[name] ?? '').join(','),
    '',
  ].join('\r\n');
}

/**
 * Starts the fake gateway.
 *
 * @param {() => string} document Returns the catalog document.
 * @returns {Promise<{ url: string; close: () => Promise<void> }>} The server.
 */
async function startServer(document) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/catalog.php') {
      response.writeHead(200, { 'Content-Type': 'text/plain' });
      response.end(document());
      return;
    }

    if (url.pathname === '/download.php') {
      // Redirect once, like the real gateway.
      response.writeHead(302, { Location: '/file.bin' });
      response.end();
      return;
    }

    if (url.pathname === '/file.bin') {
      response.writeHead(200);
      response.end(Buffer.from('level-set-bytes'));
      return;
    }

    if (url.pathname === '/submit.php') {
      response.writeHead(200);
      response.end('Success=1\nErrorMessage=');
      return;
    }

    if (url.pathname === '/rate.php') {
      response.writeHead(200);
      response.end('ok');
      return;
    }

    response.writeHead(404);
    response.end('nope');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}

export async function run() {
  const started = performance.now();
  printSection('catalog-client', 'HTTP client and session cache');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  // Pure helpers ---------------------------------------------------------
  test('parseWebResponse reads success and error', () => {
    const ok = parseWebResponse('Success=1\nErrorMessage=');
    if (!ok.success || ok.error !== '') throw new Error('success');
    const bad = parseWebResponse('Success=0\nErrorMessage=Nope');
    if (bad.success || bad.error !== 'Nope') throw new Error('error');
  });

  test('resolveDownloadUrl appends the encoded name', () => {
    const url = resolveDownloadUrl('https://x/download.php?File=', 'A B.RicochetI');
    if (url !== 'https://x/download.php?File=A%20B.RicochetI') throw new Error(url);
  });

  test('buildRatingsCsv writes the header and validates rows', () => {
    const csv = buildRatingsCsv([
      { playerName: 'Ada', levelSetName: 'Pack', overall: 5, fun: 4, graphics: 3 },
    ]);
    const lines = csv.trim().split('\n');
    if (!lines[0].startsWith('player_name,roundset_name,')) throw new Error(lines[0]);
    if (lines[1] !== 'Ada,Pack,5,4,3,,100') throw new Error(lines[1]);
  });

  test('buildRatingsCsv rejects an empty player name', () => {
    let threw = false;
    try {
      buildRatingsCsv([{ playerName: '', levelSetName: 'Pack' }]);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a throw');
  });

  test('buildRatingsCsv rejects a comma', () => {
    let threw = false;
    try {
      buildRatingsCsv([{ playerName: 'A,B', levelSetName: 'Pack' }]);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a throw');
  });

  test('the client exposes the game user agent', () => {
    if (!GAME_USER_AGENT.startsWith('Ricochet - Carom Infinity API v')) {
      throw new Error(GAME_USER_AGENT);
    }
    if (!/^\d+\.\d+\.\d+/.test(VERSION)) throw new Error(VERSION);
    if (DEFAULT_TIMEOUT <= 0) throw new Error('timeout');
  });

  const sandbox = tempDir('carom-session-');
  const server = await startServer(() => DOCUMENT);
  const DOCUMENT = buildDocument(server.url);

  let passed = 0;
  let failed = 0;

  try {
    // Session cache -----------------------------------------------------
    test('readSessionStore tolerates a missing file', async () => {
      const store = await readSessionStore(sandbox);
      if (Object.keys(store.sessions).length !== 0) throw new Error('not empty');
    });

    test('sessionFile lives under .carominfinity/cache', () => {
      if (!sessionFile(sandbox).endsWith(join('.carominfinity', 'cache', 'catalog-session.json'))) {
        throw new Error(sessionFile(sandbox));
      }
    });

    test('createSession caches the header fields', () => {
      const catalog = parseCatalog(DOCUMENT);
      const session = createSession(catalog, {
        catalogUrl: `${server.url}/catalog.php`,
        document: DOCUMENT,
      });
      if (session.entries !== 1) throw new Error(`entries = ${session.entries}`);
      if (session.fields.SessionID !== '343882') throw new Error('SessionID');
      if (!CACHED_FIELDS.includes('Download URL')) throw new Error('CACHED_FIELDS');
    });

    test('writeSession → readSession round-trips', async () => {
      const catalog = parseCatalog(DOCUMENT);
      const session = createSession(catalog, {
        catalogUrl: `${server.url}/catalog.php`,
        document: DOCUMENT,
      });
      await writeSession(sandbox, session);

      const cached = await readSession(sandbox, `${server.url}/catalog.php`);
      if (cached === null) throw new Error('no session');
      if (cached.entries !== 1) throw new Error('entries');

      const raw = JSON.parse(readFileSync(sessionFile(sandbox), 'utf8'));
      if (!raw.sessions[`${server.url}/catalog.php`]) throw new Error('not persisted');
    });

    test('requireSession validates the cached catalog', async () => {
      const session = await requireSession(sandbox, `${server.url}/catalog.php`);
      if (session.entries !== 1) throw new Error('entries');
    });

    test('requireSession rejects an unknown catalog', async () => {
      let threw = false;
      try {
        await requireSession(sandbox, 'http://nope.test/catalog.php');
      } catch {
        threw = true;
      }
      if (!threw) throw new Error('expected a throw');
    });

    test('sessionCatalog and sessionDocument agree', () => {
      const catalog = parseCatalog(DOCUMENT);
      const session = createSession(catalog, { catalogUrl: 'x', document: DOCUMENT });
      const round = sessionCatalog(session);
      if (round.entries.length !== 1) throw new Error('entries');
      if (sessionDocument(round).length === 0) throw new Error('empty document');
    });

    test('readSessionStore tolerates a corrupt cache', async () => {
      writeFileSync(sessionFile(sandbox), '{not json');
      const store = await readSessionStore(sandbox);
      if (Object.keys(store.sessions).length !== 0) throw new Error('not empty');
    });

    // Live server -------------------------------------------------------
    test('fetchCatalog downloads the document', async () => {
      const body = await fetchCatalog(`${server.url}/catalog.php`);
      if (!body.toString('latin1').includes('CCatalogWebResponse')) throw new Error('body');
    });

    test('downloadLevelSet follows redirects', async () => {
      const result = await downloadLevelSet(`${server.url}/download.php?File=`, 'a.red');
      if (result.data.toString() !== 'level-set-bytes') throw new Error(result.data.toString());
      if (!result.url.endsWith('/file.bin')) throw new Error(result.url);
    });

    test('submitLevelSet parses the response', async () => {
      const result = await submitLevelSet(`${server.url}/submit.php`, {
        fileName: 'a.red',
        data: Buffer.from('hello'),
      });
      if (!result.success) throw new Error('not successful');
    });

    test('syncRatings posts the CSV', async () => {
      const result = await syncRatings(`${server.url}/rate.php`, [
        { playerName: 'Ada', levelSetName: 'Pack' },
      ]);
      if (result.status !== 200) throw new Error(String(result.status));
    });

    test('the browser transport falls back to the global fetch', async () => {
      const { send } = await import('../src/builders/catalog/transport.browser.js');
      const response = await send(`${server.url}/catalog.php`);

      if (response.status !== 200) throw new Error(String(response.status));
      if (!new TextDecoder().decode(response.body).includes('CCatalogWebResponse')) {
        throw new Error('body');
      }
    });

    test('the browser transport reports a non-2xx status', async () => {
      const { send } = await import('../src/builders/catalog/transport.browser.js');
      let threw = false;

      try {
        await send(`${server.url}/missing.php`);
      } catch (error) {
        threw = String(error).includes('404');
      }

      if (!threw) throw new Error('expected a 404');
    });

    test('fetchCatalog surfaces a non-2xx status', async () => {
      let threw = false;
      try {
        await fetchCatalog(`${server.url}/missing.php`);
      } catch (error) {
        threw = String(error).includes('404');
      }
      if (!threw) throw new Error('expected a 404');
    });

    for (const [name, body] of assertions) {
      try {
        await body();
        passed += 1;
      } catch (error) {
        failed += 1;
        console.log(
          `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
        );
      }
    }
  } finally {
    await server.close();
    rmSync(sandbox, { recursive: true, force: true });
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'catalog-client', passed, failed, elapsed };
}

// Allow running this file directly (`node test/catalog-client.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
