import { execFileSync } from 'node:child_process';

import { hasWineRegistryKey, listWineRegistryKeys, readWineRegistryValue } from '#drm/wine.js';

/**
 * The little of the Windows registry this project is allowed to touch.
 *
 * A store that activates the game per machine records the purchase there, and
 * the folder is the same for the trial and for the full game, so the registry
 * is the only place that answers "was this copy paid for?". Reading it is the
 * whole contract:
 *
 * - **Nothing is ever written.** There is no `add`, `delete` or `import` in
 *   this file, and there is no code path that opens a key for writing.
 * - **Nothing is ever stored.** The value is compared and dropped; it is not
 *   returned to the caller, logged, hashed into a file or sent anywhere. Only
 *   the *name* of a value can end up in the report.
 * - **Nothing is required.** Any failure (no key, no permission, a timeout, a
 *   platform without a registry) is `null`, which the caller reads as "no
 *   evidence", never as "activated".
 *
 * On Windows the answer comes from `reg query`. Everywhere else it comes from
 * the `.reg` files of the Wine prefix the game was installed into — see
 * [`wine.js`](./wine.js) — which is what makes a Lutris or Bottles
 * installation buildable from Linux.
 *
 * @module drm/windows-registry
 */

/**
 * Runs `reg query` and returns its output.
 *
 * @param {string} command Binary to run.
 * @param {string[]} args Arguments.
 * @returns {string} Standard output.
 */
function run(command, args) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    // `windowsHide` keeps a console from flashing when the build runs from
    // Explorer, and the timeout keeps a wedged registry service from hanging
    // the build.
    windowsHide: true,
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/**
 * Tells whether a key exists.
 *
 * @param {string} key Key to look for, e.g. `HKLM\\Software\\Vendor`.
 * @param {import('#drm/index.js').InstallationOptions} [options] Platform
 *   overrides and the Wine prefix, when there is one.
 * @returns {boolean} `true` when the key, or one of its children, is there.
 */
export function hasRegistryKey(key, options = {}) {
  const platform = options.platform ?? process.platform;
  const prefix = options.prefix ?? null;

  if (prefix !== null) return hasWineRegistryKey(prefix, key);

  if (platform !== 'win32') return false;

  const exec = options.run ?? run;

  try {
    exec('reg', ['query', key]);

    return true;
  } catch {
    return false;
  }
}

/**
 * Lists the sub-keys of a registry key.
 *
 * @param {string} key Key to list, e.g. `HKLM\\Software\\Vendor\\GameDB`.
 * @param {import('#drm/index.js').InstallationOptions} [options] Platform
 *   overrides and the Wine prefix, when there is one.
 * @returns {string[]} The name of each sub-key, without the parent path.
 */
export function listRegistryKeys(key, options = {}) {
  const platform = options.platform ?? process.platform;
  const prefix = options.prefix ?? null;

  if (prefix !== null) return listWineRegistryKeys(prefix, key);

  if (platform !== 'win32') return [];

  const exec = options.run ?? run;

  try {
    const stdout = String(exec('reg', ['query', key]));
    const base = key.toLowerCase();

    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.toLowerCase().startsWith(`${base}\\`))
      .map((line) => line.slice(key.length + 1))
      .filter((name) => name.length > 0 && !name.includes('\\'));
  } catch {
    return [];
  }
}

/**
 * Reads one value from the Windows registry.
 *
 * @param {string} key Key to read, e.g. `HKCU\\Software\\Vendor\\Game`.
 * @param {string} name Value name inside the key.
 * @param {import('#drm/index.js').InstallationOptions & { run?: (command: string, args: string[]) => string | Buffer }} [options]
 *   `prefix` reads a Wine prefix, `platform` decides whether `reg` is asked at
 *   all, and `run` is the seam the tests use to answer without either.
 * @returns {string | null} The value, or `null` when it is not there.
 */
export function readRegistryValue(key, name, options = {}) {
  const platform = options.platform ?? process.platform;
  const prefix = options.prefix ?? null;

  if (prefix !== null) return readWineRegistryValue(prefix, key, name);

  if (platform !== 'win32') return null;

  const exec = options.run ?? run;

  try {
    const stdout = String(exec('reg', ['query', key, '/v', name]));
    // `    Name    REG_SZ    the value`
    const match = /^\s{2,}\S.*?\s{2,}REG_[A-Z_]+\s+(.+?)\s*$/m.exec(stdout);

    return match === null ? null : match[1];
  } catch {
    return null;
  }
}
