import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The registry of a Windows installation that is not running on Windows.
 *
 * A copy of the game is often installed inside a Wine prefix
 * (Lutris, Bottles, plain `WINEPREFIX`) and dumped from Linux. There is no
 * `reg.exe` to ask, but there does not need to be: a prefix is a folder, and
 * its registry is two text files.
 *
 * ```text
 * ~/Games/example/
 *   drive_c/Program Files/Ricochet - Infinity/   ← the game
 *   user.reg                                     ← HKEY_CURRENT_USER
 *   system.reg                                   ← HKEY_LOCAL_MACHINE
 * ```
 *
 * Reading them directly is also the strictest option available: no process is
 * spawned, nothing is written, and the file is opened read-only.
 *
 * @module drm/wine
 */

/**
 * Hive name to the file that holds it.
 *
 * @type {Readonly<Record<string, string>>}
 */
const HIVES = Object.freeze({
  HKCU: 'user.reg',
  HKEY_CURRENT_USER: 'user.reg',
  HKU: 'user.reg',
  HKEY_USERS: 'user.reg',
  HKLM: 'system.reg',
  HKEY_LOCAL_MACHINE: 'system.reg',
});

/**
 * The prefixes already parsed, keyed by file, so a build reads each one once.
 *
 * @type {Map<string, Map<string, Map<string, string>>>}
 */
const cache = new Map();

/**
 * Finds the Wine prefix a folder belongs to.
 *
 * @param {string} dir Folder to inspect.
 * @param {NodeJS.ProcessEnv} [env] Environment to fall back on.
 * @returns {string | null} The prefix root, or `null` when there is none.
 */
export function winePrefixOf(dir, env = process.env) {
  const match = /^(.*?)[\\/]drive_c(?:[\\/]|$)/i.exec(dir);

  if (match !== null && match[1].length > 0) return match[1];

  const configured = env.WINEPREFIX;

  return configured !== undefined && configured.length > 0 ? configured : null;
}

/**
 * Unescapes the body of a `.reg` string value.
 *
 * @param {string} value Raw text, without the surrounding quotes.
 * @returns {string} The value.
 */
function unescape(value) {
  return value.replace(/\\(.)/g, (_, char) => {
    if (char === 'n') return '\n';
    if (char === 'r') return '\r';
    if (char === '0') return '\0';

    return char;
  });
}

/**
 * Splits a `.reg` file into its sections.
 *
 * The format is line oriented and old, so this is the whole grammar that
 * matters: a `[Key\\Path]` line opens a section, `"Name"=value` and `@=value`
 * set a value, and `#`/`;` start a comment.
 *
 * @param {string} text File contents.
 * @returns {Map<string, Map<string, string>>} Lower-case key to value name to value.
 */
function parse(text) {
  /** @type {Map<string, Map<string, string>>} */
  const sections = new Map();

  /** @type {Map<string, string> | null} */
  let current = null;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (trimmed.length === 0 || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('[')) {
      const end = trimmed.lastIndexOf(']');
      const raw = end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
      // A key is written with its separators escaped: `[Software\\Vendor\\Game]`.
      const name = raw.replace(/\\\\/g, '\\').toLowerCase();

      current = sections.get(name) ?? new Map();
      sections.set(name, current);
      continue;
    }

    if (current === null) continue;

    const match = /^(?:"((?:[^"\\]|\\.)*)"|(@))=(.*)$/.exec(trimmed);

    if (match === null) continue;

    current.set((match[1] ?? '@').toLowerCase(), match[3].trim());
  }

  return sections;
}

/**
 * Reads a value out of a `.reg` file, once per process.
 *
 * @param {string} file Absolute path of the `.reg` file.
 * @returns {Map<string, Map<string, string>>} The parsed file.
 */
function load(file) {
  const cached = cache.get(file);

  if (cached !== undefined) return cached;

  /** @type {Map<string, Map<string, string>>} */
  let sections = new Map();

  try {
    sections = parse(readFileSync(file, 'latin1'));
  } catch {
    // A prefix without a registry is a prefix with no keys in it.
  }

  cache.set(file, sections);

  return sections;
}

/**
 * Reads one value from the registry of a Wine prefix.
 *
 * @param {string} prefix Root of the prefix (the folder with `drive_c`).
 * @param {string} key Key to read, e.g. `HKCU\\Software\\Vendor\\Game`.
 * @param {string} name Value name inside the key.
 * @returns {string | null} The value, or `null` when it is not there.
 */
export function readWineRegistryValue(prefix, key, name) {
  const [hive, ...rest] = key.split('\\');
  const file = HIVES[hive.toUpperCase()];

  if (file === undefined) return null;

  const sections = load(join(prefix, file));
  const section = sections.get(rest.join('\\').toLowerCase());
  const value = section?.get(name.toLowerCase());

  if (value === undefined) return null;

  const string = /^"(.*)"$/s.exec(value);

  if (string !== null) return unescape(string[1]);

  const dword = /^dword:([0-9a-f]+)$/i.exec(value);

  if (dword !== null) return String(Number.parseInt(dword[1], 16));

  return value;
}

/**
 * Tells whether a key exists in the registry of a Wine prefix.
 *
 * @param {string} prefix Root of the prefix (the folder with `drive_c`).
 * @param {string} key Key to look for, e.g. `HKLM\\Software\\Vendor`.
 * @returns {boolean} `true` when the key, or one of its children, is there.
 */
export function hasWineRegistryKey(prefix, key) {
  const [hive, ...rest] = key.split('\\');
  const file = HIVES[hive.toUpperCase()];

  if (file === undefined) return false;

  const wanted = rest.join('\\').toLowerCase();
  const sections = load(join(prefix, file));

  if (sections.has(wanted)) return true;

  return [...sections.keys()].some((name) => name.startsWith(`${wanted}\\`));
}

/**
 * Lists the sub-keys of a key in the registry of a Wine prefix.
 *
 * @param {string} prefix Root of the prefix (the folder with `drive_c`).
 * @param {string} key Key to list, e.g. `HKLM\\Software\\Vendor\\GameDB`.
 * @returns {string[]} The name of each sub-key, without the parent path.
 */
export function listWineRegistryKeys(prefix, key) {
  const [hive, ...rest] = key.split('\\');
  const file = HIVES[hive.toUpperCase()];

  if (file === undefined) return [];

  const base = rest.join('\\').toLowerCase();
  const sections = load(join(prefix, file));
  /** @type {string[]} */
  const keys = [];

  for (const name of sections.keys()) {
    if (!name.startsWith(`${base}\\`)) continue;

    const child = name.slice(base.length + 1);

    // One level only: a grandchild is a different game's business.
    if (child.length === 0 || child.includes('\\')) continue;

    keys.push(child);
  }

  return keys;
}

/**
 * Forgets every prefix read so far.
 *
 * @returns {void}
 */
export function resetWineCache() {
  cache.clear();
}
