import { defineConfig } from 'vite';
// @ts-expect-error type error without @types/node package
import process from 'node:process';

const host = process.env.TAURI_DEV_HOST;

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

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Compile-time constant, so the branch that is off costs nothing: a release
  // does not carry the test hooks at all.
  define: {
    // `window.carom` is a development tool: it is on while `vite` serves the
    // page and off in a release, unless `VITE_TEST_API` says otherwise.
    __TEST_API__: JSON.stringify(flag(process.env.VITE_TEST_API, command === 'serve')),
  },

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