/**
 * `node:os` in the window.
 *
 * `os-browserify` reports `browser` and `/` for the platform and the home
 * directory. That is fine for the builder, but the licence gate checks the
 * registry and the per-user receipts of the real machine, so the Tauri shell
 * seeds `process.platform` and `process.env.HOME` from the host before running
 * a command and this shim answers with them.
 *
 * @module builders/browser/os
 */

// @ts-expect-error -- the package ships no type declarations.
import * as os from 'os-browserify/browser.js';

export const EOL = os.EOL;
export const arch = os.arch;
export const cpus = os.cpus;
export const endianness = os.endianness;
export const freemem = os.freemem;
export const hostname = os.hostname;
export const loadavg = os.loadavg;
export const networkInterfaces = os.networkInterfaces;
export const release = os.release;
export const tmpDir = os.tmpdir;
export const tmpdir = os.tmpdir;
export const totalmem = os.totalmem;
export const type = os.type;
export const uptime = os.uptime;

/**
 * Reads the home directory of the host.
 *
 * @returns {string} The home directory, or `/` when the host did not say.
 */
export function homedir() {
  return globalThis.process?.env?.HOME || globalThis.process?.env?.USERPROFILE || os.homedir();
}

/**
 * Reads the platform of the host.
 *
 * @returns {string} The Node.js platform name (`linux`, `win32`, ...).
 */
export function platform() {
  return globalThis.process?.platform || os.platform();
}
