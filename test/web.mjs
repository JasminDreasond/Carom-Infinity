#!/usr/bin/env node
/**
 * Exercises the browser shell: the test hooks and the build that arms them.
 *
 * `src/web/` is the only layer Node cannot import (it is TypeScript, and it
 * talks to the DOM), so it is bundled with the same Vite the client uses and
 * the bundle is driven with a fake `window`. What runs here is the code that
 * ships, built twice — once with the hooks and once without — which is also
 * what proves the constants `vite.config.ts` defines are load-bearing.
 *
 * @module test/web
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build } from 'vite';

import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/**
 * Builds an entry the way `vite` does, with the constants it injects.
 *
 * @param {string} entry Entry point, relative to the project root.
 * @param {{ testApi: boolean; catalogUrl?: string }} defines What the build is.
 * @returns {Promise<{ file: string; source: string }>} The entry chunk and every chunk it shipped.
 */
async function bundle(entry, { testApi, catalogUrl = '' }) {
  const outDir = tempDir('carom-web-');
  const name = 'entry.js';

  await build({
    configFile: false,
    logLevel: 'error',
    define: {
      __TEST_API__: JSON.stringify(testApi),
      __CATALOG_URL__: JSON.stringify(catalogUrl),
    },
    build: {
      outDir,
      emptyOutDir: true,
      minify: false,
      lib: { entry, formats: ['es'], fileName: () => name },
    },
  });

  const file = join(outDir, name);

  if (!existsSync(file)) throw new Error(`vite did not write ${file}`);

  const source = readdirSync(outDir)
    .map((chunk) => readFileSync(join(outDir, chunk), 'utf8'))
    .join('\n');

  return { file, source };
}

/**
 * Builds a `window` good enough for the test hooks.
 *
 * @returns {Window} The fake window.
 */
function fakeWindow() {
  return /** @type {any} */ ({});
}

/**
 * Imports a fresh copy of the bundle.
 *
 * @param {string} file Path of the bundle.
 * @returns {Promise<typeof import('../src/web/test/test-api.js')>} The module.
 */
async function load(file) {
  return import(`${pathToFileURL(file).href}?run=${Math.random()}`);
}

/**
 * Starts a level server that answers with a one-entry catalog.
 *
 * @returns {Promise<{ url: string; close: () => Promise<void> }>} The server.
 */
async function startServer() {
  const server = createServer((request, response) => {
    response.end(
      [
        'CCatalogWebResponse',
        '{',
        '  Success=1',
        '  SessionID=7',
        '  Download URL=https://example.test/raw/',
        '  Image URL=https://example.test/images/',
        '}',
        'id,name,rounds,author,gameversion,imageurl,rating,downloads,description',
        '1,Space Pack,26,Reflexive,2,space.jpg,4.1,40,Space rounds',
        '',
      ].join('\r\n'),
    );
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}/catalog.php`,
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}

export async function run() {
  const started = performance.now();
  printSection('web', 'the browser shell and its test hooks');

  const server = await startServer();
  const plain = await bundle('src/web/main.ts', { testApi: false });
  const shipped = await bundle('src/web/main.ts', { testApi: true });
  const hooks = await bundle('src/web/test/test-api.ts', { testApi: true });
  const configured = await bundle('src/web/main.ts', {
    testApi: false,
    catalogUrl: 'https://example.test/gateway/catalog.php',
  });

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('a build without the hooks does not ship them', () => {
    if (plain.source.includes('carom')) throw new Error('the hooks leaked');
  });

  test('a build with the hooks ships them', () => {
    if (!shipped.source.includes('CatalogService')) throw new Error('the catalog is missing');
  });

  test('the catalog of the build is the configured one', () => {
    const url = 'https://example.test/gateway/catalog.php';

    if (!configured.source.includes(url)) throw new Error('catalog_url is not in the bundle');
    if (plain.source.includes(url)) throw new Error('a build without one leaked it');
  });

  test('a build with the hooks installs them', async () => {
    const { installTestApi } = await load(hooks.file);
    const window = fakeWindow();

    globalThis.window = window;

    if (installTestApi(window)?.test !== true) throw new Error('not installed');
    if (window.carom?.catalog === undefined) throw new Error('no catalog');
  });

  test('installing twice keeps the first API', async () => {
    const { installTestApi } = await load(hooks.file);
    const window = fakeWindow();
    const first = installTestApi(window);

    if (first === undefined) throw new Error('not installed');
    if (installTestApi(window) !== first) throw new Error('replaced');
  });

  test('the catalog API is the one the game uses', async () => {
    const { installTestApi } = await load(hooks.file);
    const catalog = installTestApi(fakeWindow())?.catalog;

    if (catalog?.CatalogService?.name !== 'CatalogService') throw new Error('CatalogService');
    if (catalog.Rating.name !== 'Rating') throw new Error('Rating');
    if (catalog.Catalog.name !== 'Catalog') throw new Error('Catalog');
    if (typeof catalog.open !== 'function') throw new Error('open');

    const service = await catalog.open(server.url);

    if (!(service instanceof catalog.CatalogService)) throw new Error('open()');
    if (service.size !== 1) throw new Error(`size = ${service.size}`);
    if (service.find('Space Pack')?.id !== '1') throw new Error('find');
  });

  let passed = 0;
  let failed = 0;

  try {
    for (const [name, assertion] of assertions) {
      try {
        await assertion();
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
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'web', passed, failed, elapsed };
}

// Allow running this file directly (`node test/web.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
