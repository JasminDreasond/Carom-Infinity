import { defineConfig } from 'vite';
// @ts-expect-error type error without @types/node package
import { existsSync, readFileSync } from 'node:fs';
// @ts-expect-error type error without @types/node package
import { join } from 'node:path';
// @ts-expect-error type error without @types/node package
import process from 'node:process';

import { caromManifest } from './scripts/manifest.mjs';

const host = process.env.TAURI_DEV_HOST;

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
  const file = join(process.cwd(), 'ricochet.config.json');
  if (!existsSync(file)) return '';

  try {
    const { catalog_url: url } = JSON.parse(readFileSync(file, 'utf8'));

    return typeof url === 'string' ? url.trim() : '';
  } catch {
    return '';
  }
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
    // `version` of `package.json`, safe to read in the browser.
    __APP_VERSION__: JSON.stringify(readAppVersion()),
  },

  plugins: [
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
