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

import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/** The stylesheet that dresses the pointer in the game's art. */
const CURSORS_CSS = 'src/web/sass/_cursors.scss';

/** The sprite manifest, which is what says which cursors the game has. */
const SPRITES = 'dump/data/sprites.json';

/**
 * Builds an entry the way `vite` does, with the constants it injects.
 *
 * @param {string} entry Entry point, relative to the project root.
 * @param {{ testApi: boolean; catalogUrl?: string; browserBuild?: boolean; minify?: boolean }} defines What the build is.
 * @returns {Promise<{ file: string; source: string }>} The entry chunk and every chunk it shipped.
 */
async function bundle(entry, { testApi, catalogUrl = '', browserBuild = false, minify = false }) {
  const outDir = tempDir('carom-web-');
  const name = 'entry.js';

  await build({
    configFile: false,
    logLevel: 'error',
    define: {
      __TEST_API__: JSON.stringify(testApi),
      __CATALOG_URL__: JSON.stringify(catalogUrl),
      __BROWSER_BUILD__: JSON.stringify(browserBuild),
      __APP_VERSION__: JSON.stringify('0.0.0-test'),
    },
    build: {
      outDir,
      emptyOutDir: true,
      minify,
      lib: { entry, formats: ['es'], fileName: () => name },
    },
  });

  const file = join(outDir, name);

  if (!existsSync(file)) throw new Error(`vite did not write ${file}`);

  // The builder and the developer CLI are lazy chunks of their own and are the
  // only places that import Node built-ins: `vite.config.ts` polyfills them for
  // the real build, while this bundle runs without the project config.
  const lazy = ['browser-builder-', 'cli-console-', 'pipeline-', 'vfs-'];
  const source = readdirSync(outDir)
    .filter((chunk) => !lazy.some((prefix) => chunk.startsWith(prefix)))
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
  return /** @type {any} */ ({ addEventListener() {} });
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

  // Importing `#api/Game.js` reaches the browser storage, which listens for
  // `storage` events as soon as the module is evaluated.
  if (globalThis.window === undefined) {
    globalThis.window = /** @type {any} */ ({ addEventListener() {} });
  }

  const server = await startServer();
  const plain = await bundle('src/web/main.ts', { testApi: false });
  const shipped = await bundle('src/web/main.ts', { testApi: true });
  const hooks = await bundle('src/web/test/test-api.ts', { testApi: true });
  const configured = await bundle('src/web/main.ts', {
    testApi: true,
    catalogUrl: 'https://example.test/gateway/catalog.php',
  });
  const browserBuild = await bundle('src/web/main.ts', {
    testApi: false,
    browserBuild: true,
    minify: true,
  });
  const noBrowserBuild = await bundle('src/web/main.ts', { testApi: false, minify: true });
  const cursors = await bundle('src/web/utils/cursors.ts', { testApi: false });
  const i18n = await bundle('src/web/i18n/index.ts', { testApi: false });
  const dump = await bundle('src/web/utils/dump.ts', { testApi: false });
  const contextMenu = await bundle('src/web/input/context-menu.ts', { testApi: false });
  const shortcuts = await bundle('src/web/input/shortcuts.ts', { testApi: false });
  const play = await bundle('src/web/utils/play.ts', { testApi: false });

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('a build without the hooks does not ship them', () => {
    // `installTestApi` is the module the hooks live in: a release drops the
    // branch and the chunk behind it, so the name cannot be in the bundle.
    // (The app is called Carom, so the name of the global is not a signal.)
    if (plain.source.includes('installTestApi')) throw new Error('the hooks leaked');
  });

  test('the client ships no Node builtin', () => {
    // The whole point of `#api/source.platform` and `#builders/zip/inflate`:
    // `node:fs` and `node:zlib` never reach the browser, which has neither.
    const builtin = plain.source.match(/["']node:[a-z/]+["']/);

    if (builtin !== null) throw new Error(`${builtin[0]} is in the browser bundle`);
  });

  test('a build with the hooks ships them', () => {
    if (!shipped.source.includes('CatalogService')) throw new Error('the catalog is missing');
  });

  test('the client is built against the configured catalog', () => {
    const url = 'https://example.test/gateway/catalog.php';

    if (!configured.source.includes(url)) throw new Error('catalog_url is not in the bundle');
  });

  test('the browser build is opt-in', () => {
    if (noBrowserBuild.source.includes('webkitdirectory')) {
      throw new Error('browser build is enabled by default');
    }

    if (!browserBuild.source.includes('webkitdirectory')) {
      throw new Error('browser_build did not enable the folder picker');
    }
  });

  test('a build with the hooks installs them', async () => {
    const { installTestApi, setTestGame } = await load(hooks.file);
    const window = fakeWindow();

    globalThis.window = window;

    if (installTestApi(window)?.test !== true) throw new Error('not installed');
    if (window.carom?.catalog === undefined) throw new Error('no catalog');
    if (typeof window.carom?.loading?.show !== 'function') throw new Error('no loading.show');
    if (typeof window.carom?.loading?.hide !== 'function') throw new Error('no loading.hide');
    if (typeof window.carom?.save?.reset !== 'function') throw new Error('no save.reset');
    if (typeof window.carom?.unlock?.list !== 'function') throw new Error('no unlock.list');
    if (typeof window.carom?.unlock?.unlock !== 'function') throw new Error('no unlock.unlock');
    if (typeof window.carom?.unlock?.unlockStory !== 'function') {
      throw new Error('no unlock.unlockStory');
    }
    if (typeof window.carom?.unlock?.effect !== 'function') throw new Error('no unlock.effect');
    if (typeof window.carom?.unlock?.demo !== 'function') throw new Error('no unlock.demo');
    if (typeof window.carom?.mobile?.show !== 'function') throw new Error('no mobile.show');
    if (typeof window.carom?.mobile?.hide !== 'function') throw new Error('no mobile.hide');
    if (typeof window.carom?.mobile?.toggle !== 'function') throw new Error('no mobile.toggle');
    if (typeof window.carom?.mobile?.isVisible !== 'function')
      throw new Error('no mobile.isVisible');
    if (window.carom?.game !== undefined) throw new Error('a game appeared before boot');

    const game = { id: 'live' };

    setTestGame(game);

    if (window.carom?.game !== game) throw new Error('carom.game is not the live game');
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

  test('TinyI18 keeps English and only the selected locale in memory', async () => {
    const instance = await load(i18n.file);

    if (instance.getLocale() !== 'en') throw new Error(`default = ${instance.getLocale()}`);
    if (instance.t('common.back') !== 'Back') throw new Error('English is not loaded');
    if (instance.t('missing.key', undefined, 'fallback') !== 'fallback') {
      throw new Error('missing keys do not use the fallback');
    }

    instance.registerDumpStrings({ 'dump.test': 'Dump text' });
    if (instance.t('dump.test') !== 'Dump text') throw new Error('dump texts are not cached');

    await instance.setLocale('pt-BR');
    if (instance.t('common.back') !== 'Voltar') throw new Error('pt-BR was not loaded');
    if (instance.t('dump.achievement.Brick%20Shooter.name') !== 'Atirador de Tijolos') {
      throw new Error('pt-BR dump translations are not loaded');
    }
    if (instance.t('missing.key', undefined, 'fallback') !== 'fallback') {
      throw new Error('fallback broke with a selected locale');
    }
    if (instance.loadedLocaleCount() !== 2) throw new Error('pt-BR kept another locale');

    instance.registerModTranslations(
      new Map([
        ['en', { 'common.back': 'Back (mod)' }],
        ['pt-BR', { 'common.back': 'Voltar (mod)', 'mod.only': 'Sim' }],
      ]),
    );
    if (instance.t('common.back') !== 'Voltar (mod)' || instance.t('mod.only') !== 'Sim') {
      throw new Error('mod translations are not applied');
    }
    instance.registerModTranslations(new Map());

    await instance.setLocale('es');
    if (instance.t('common.back') !== 'Volver') throw new Error('es was not loaded');
    if (instance.loadedLocaleCount() !== 2) throw new Error('es kept another locale');

    await instance.setLocale('en');
    if (instance.t('common.back') !== 'Back') throw new Error('English was unloaded');
    if (instance.loadedLocaleCount() !== 1) throw new Error('English kept a locale');
  });

  test('the archive has one name on every platform', async () => {
    const { DUMP_FILE, DUMP_PATH } = await load(dump.file);

    if (DUMP_FILE !== 'r-dump.dat') throw new Error(DUMP_FILE);
    if (DUMP_PATH !== '/r-dump.dat') throw new Error(DUMP_PATH);
  });

  test('a file that is not an archive never reaches the storage', async () => {
    const { assertDump } = await load(dump.file);
    const zip = new Uint8Array(32);

    zip.set([0x50, 0x4b, 0x03, 0x04]);

    const rejects = (name, bytes) => {
      try {
        assertDump('file.dat', bytes);
      } catch {
        return true;
      }

      throw new Error(`${name} was accepted`);
    };

    if (!rejects('empty', new Uint8Array())) throw new Error('empty');
    if (!rejects('text', new TextEncoder().encode('not an archive at all, no'))) {
      throw new Error('text');
    }

    // A real archive passes, and so does the one the builder writes.
    assertDump('r-dump.dat', zip);
  });

  test('the right button belongs to the board, except in a field', async () => {
    const { isSelectable, SELECTABLE } = await load(contextMenu.file);

    /** A stand-in for the element a click lands on. */
    class FakeElement {
      constructor(selectable) {
        this.selectable = selectable;
      }

      closest() {
        return this.selectable ? this : null;
      }
    }

    const { Element } = globalThis;

    globalThis.Element = FakeElement;

    try {
      if (!isSelectable(new FakeElement(true))) throw new Error('a field lost its menu');
      if (isSelectable(new FakeElement(false))) throw new Error('the page kept its menu');
      if (isSelectable(null)) throw new Error('a missing target kept its menu');
      if (!SELECTABLE.includes('input')) throw new Error(SELECTABLE);
    } finally {
      globalThis.Element = Element;
    }
  });

  test('a right click is measured on the board, not on the screen', async () => {
    const { boardPosition } = await load(contextMenu.file);
    const canvas = {
      width: 800,
      height: 600,
      getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 300 }),
    };

    const corner = boardPosition(canvas, { clientX: 10, clientY: 20 });
    const middle = boardPosition(canvas, { clientX: 210, clientY: 170 });

    if (corner.x !== 0 || corner.y !== 0) throw new Error(JSON.stringify(corner));
    if (middle.x !== 400 || middle.y !== 300) throw new Error(JSON.stringify(middle));
  });

  test('levelProgress unlocks the next unplayed level from completion', async () => {
    const { levelProgress } = await load(play.file);
    const profile = {
      roundSet: () => ({
        'Number Of Rounds Completed': 1,
        'Last Selected Starting Round': 4,
      }),
    };
    const progress = levelProgress(profile, 'Rounds/Test', 5);

    if (progress.completed !== 1) throw new Error(`completed = ${progress.completed}`);
    if (progress.unlocked !== 2) throw new Error(`unlocked = ${progress.unlocked}`);
    if (!progress.levels[0].completed || progress.levels[1].completed) {
      throw new Error('wrong completed flags');
    }
    if (!progress.levels[1].unlocked || progress.levels[2].unlocked) {
      throw new Error('only the next level should be unlocked');
    }
  });

  test('F5, F11 and F12 are the only keys the client takes', async () => {
    const { isShortcutEnabled, shortcutOf } = await load(shortcuts.file);

    if (shortcutOf({ key: 'F5' }) !== 'reload') throw new Error('F5');
    if (shortcutOf({ key: 'F11' }) !== 'fullscreen') throw new Error('F11');
    if (shortcutOf({ key: 'F12' }) !== 'devtools') throw new Error('F12');
    if (shortcutOf({ key: 'F10' }) !== undefined) throw new Error('F10');
    if (shortcutOf({ key: 'a' }) !== undefined) throw new Error('a');

    // The reload is the developer's, and a release leaves the key alone.
    if (!isShortcutEnabled('reload', true)) throw new Error('no reload while developing');
    if (isShortcutEnabled('reload', false)) throw new Error('a release took F5');
    if (!isShortcutEnabled('fullscreen', false)) throw new Error('a release lost F11');
    if (!isShortcutEnabled('devtools', false)) throw new Error('a release lost F12');
  });

  test('a cursor is a custom property the stylesheet can read', async () => {
    const { cursorProperty, cursorValue, dumpUrl } = await load(cursors.file);

    if (cursorProperty('MouseCursor') !== '--cursor-mouse-cursor') {
      throw new Error(cursorProperty('MouseCursor'));
    }

    if (cursorProperty('Can Move X Cursor') !== '--cursor-can-move-x-cursor') {
      throw new Error(cursorProperty('Can Move X Cursor'));
    }

    if (dumpUrl('/dump', 'a/b.png') !== '/dump/a/b.png') throw new Error('dumpUrl');
    if (dumpUrl('https://x.test/d/', 'a.png') !== 'https://x.test/d/a.png') throw new Error('url');

    const value = cursorValue({ url: 'assets/c.png', hotspot: { x: 6, y: 0 } }, '/dump/');

    if (value !== 'url("/dump/assets/c.png") 6 0') throw new Error(value);
  });

  test('the stylesheet only asks for cursors the game has', async () => {
    if (!existsSync(SPRITES)) {
      requireDump('web');

      return;
    }

    const { CursorCatalogue } = await import('../src/data/Cursor.js');
    const { cursorProperty } = await load(cursors.file);
    const sprites = Object.keys(JSON.parse(readFileSync(SPRITES, 'utf8')));
    const known = new Set(CursorCatalogue.from(sprites).all.map((c) => cursorProperty(c.name)));
    const css = readFileSync(CURSORS_CSS, 'utf8');
    const used = new Set([...css.matchAll(/var\((--cursor-[a-z0-9-]+)/g)].map((m) => m[1]));

    if (used.size === 0) throw new Error('the stylesheet uses no cursor at all');

    for (const property of used) {
      if (!known.has(property)) {
        throw new Error(`${property} is not a cursor of the game`);
      }
    }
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
