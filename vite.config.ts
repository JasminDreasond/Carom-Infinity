import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// @ts-expect-error type error without @types/node package
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error type error without @types/node package
import { join } from 'node:path';
// @ts-expect-error type error without @types/node package
import process from 'node:process';
// @ts-expect-error type error without @types/node package
import { fileURLToPath } from 'node:url';

import { assertDevEnvironment } from './scripts/dev-guard.mjs';
import { caromManifest } from './scripts/manifest.mjs';

const host = process.env.TAURI_DEV_HOST;

/**
 * Absolute path of a browser shim under `src/builders/browser/`.
 *
 * @param {string} name File name inside the folder.
 * @returns {string} Absolute path.
 */
function browserShim(name) {
  return fileURLToPath(new URL(`./src/builders/browser/${name}`, import.meta.url));
}

/**
 * Node built-ins the builder imports that have to be replaced instead of
 * polyfilled.
 *
 * They go through the `overrides` option of `nodePolyfills()` so the plugin
 * swaps them before its own mock.
 */
const BROWSER_SHIMS = {
  // `fs` is a folder: the plugin appends `/promises` to the override, which
  // resolves to `fs/promises.js` next to `fs/index.js`.
  fs: browserShim('fs'),
  child_process: browserShim('child-process.js'),
  module: browserShim('module.js'),
  os: browserShim('os.js'),
};

/**
 * Node built-ins the browser builder uses. Only these are polyfilled so the
 * client bundle stays small.
 */
const POLYFILLS = [
  'assert',
  'buffer',
  'child_process',
  'crypto',
  'events',
  'fs',
  'module',
  'os',
  'path',
  'process',
  'stream',
  'string_decoder',
  'timers',
  'url',
  'util',
  'zlib',
];

/**
 * Reads `ricochet.config.json` from the project root.
 *
 * @returns {Record<string, unknown>} The parsed config, or an empty object.
 */
function readConfig() {
  const file = join(process.cwd(), 'ricochet.config.json');
  if (!existsSync(file)) return {};

  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));

    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Reads `catalog_url` out of `ricochet.config.json`.
 *
 * The file is the CLI's, and it is the only place the level server is
 * configured, so the client is built against the same value instead of
 * growing a second setting.
 *
 * @returns {string} The catalog URL, empty when the file (or the key) is missing.
 */
function readCatalogUrl() {
  const { catalog_url: url } = readConfig();

  return typeof url === 'string' ? url.trim() : '';
}

/**
 * Whether the browser build is allowed to build a game folder.
 *
 * It is off by default: building reads a whole folder from the user's disk
 * through the folder picker, which is a desktop-only convenience until the
 * project opts in with `browser_build: true`.
 *
 * @returns {boolean} `true` when `browser_build` is enabled.
 */
function readBrowserBuild() {
  return readConfig().browser_build === true;
}

/**
 * Values of an environment variable that mean "yes".
 *
 * @type {readonly string[]}
 */
const TRUTHY = ['1', 'true', 'yes'];

/**
 * Reads a boolean out of the environment.
 *
 * @param {string | undefined} value Raw value.
 * @param {boolean} fallback What an unset variable means.
 * @returns {boolean} The value, or the fallback when it is unset.
 */
function flag(value, fallback) {
  if (value === undefined || value === '') return fallback;

  return TRUTHY.includes(value.toLowerCase());
}

/**
 * Reads `version` from `package.json` for the browser bundle.
 *
 * `src/utils/version.mjs` reads it from disk with `node:fs`, which the browser
 * does not have, so the value is baked in at build time instead.
 *
 * @returns {string} The package version.
 */
function readAppVersion() {
  try {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));

    return typeof manifest.version === 'string' ? manifest.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Compile-time constant, so the branch that is off costs nothing: a release
  // does not carry the test hooks at all.
  define: {
    // `window.carom` is a development tool: it is on while `vite` serves the
    // page and off in a release, unless `VITE_TEST_API` says otherwise.
    __TEST_API__: JSON.stringify(flag(process.env.VITE_TEST_API, command === 'serve')),
    // The level server the client opens when it is not told otherwise.
    __CATALOG_URL__: JSON.stringify(readCatalogUrl()),
    // Whether the browser tab may build r-dump.dat from a game folder.
    __BROWSER_BUILD__: JSON.stringify(readBrowserBuild()),
    // `version` of `package.json`, safe to read in the browser.
    __APP_VERSION__: JSON.stringify(readAppVersion()),
  },

  resolve: {
    alias: [
      // `sharp` is a native module; the browser build only needs the two
      // operations `src/builders/browser/sharp.js` implements with a canvas.
      { find: /^sharp$/, replacement: browserShim('sharp.js') },
    ],
  },

  plugins: [
    {
      name: 'carom-dev-guard',
      async configureServer() {
        await assertDevEnvironment(process.cwd());
      },
    },
    nodePolyfills({
      // Only the built-ins the builder (and its dependencies) import.
      include: POLYFILLS,
      overrides: BROWSER_SHIMS,
      globals: {
        Buffer: true,
        process: true,
      },
    }),
    // The web app manifest and the favicons are derived from `package.json` and
    // `src-tauri/tauri.conf.json`, so `vite` and `vite build` cannot disagree
    // with the desktop bundle about what the app is called.
    caromManifest(),
  ],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**'],
    },
  },
}));
