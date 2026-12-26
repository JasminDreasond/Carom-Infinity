/**
 * `node:child_process` in the window.
 *
 * The browser build never runs a child process. The only exception is the
 * Windows registry read by the licence gate: the Tauri shell snapshots
 * `reg query` for the shops it knows about before a command runs and
 * [`setRegistrySnapshot`] serves the same output the Node CLI would have read,
 * so the DRM check keeps working in the desktop window.
 *
 * @module builders/browser/child-process
 */

/**
 * Registry output keyed by the root key that was queried.
 *
 * @type {Record<string, string>}
 */
let registry = {};

/**
 * Replaces the registry snapshot used by {@link execFileSync}.
 *
 * @param {Record<string, string> | null | undefined} snapshot Output of `reg query <key> /s`.
 * @returns {void}
 */
export function setRegistrySnapshot(snapshot) {
  registry = snapshot ?? {};
}

/**
 * Builds the error every entry point throws.
 *
 * @param {string} command Command that was requested.
 * @returns {NodeJS.ErrnoException} The error.
 */
function unavailable(command) {
  const error = /** @type {NodeJS.ErrnoException} */ (
    new Error(`Cannot run "${command}": child processes are not available in the browser build.`)
  );
  error.code = 'ENOENT';

  return error;
}

/**
 * Answers `reg query` from the snapshot taken by the Tauri shell.
 *
 * @param {string[]} args Arguments passed to `reg`.
 * @returns {string} Standard output of `reg query`.
 * @throws {NodeJS.ErrnoException} When the key is not in the snapshot.
 */
function queryRegistry(args) {
  const key = args[0] === 'query' ? args[1] : undefined;

  if (key === undefined) throw unavailable('reg');

  const wanted = key.toLowerCase();
  const match = Object.entries(registry).find(([root]) => {
    const normalized = root.toLowerCase();

    return wanted === normalized || wanted.startsWith(`${normalized}\\`);
  });

  if (match === undefined) throw unavailable('reg');

  const blocks = match[1]
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trimStart().toLowerCase().startsWith(wanted));

  if (blocks.length === 0) throw unavailable('reg');

  return blocks.join('\n\n');
}

/**
 * `child_process.execFile` replacement.
 *
 * @param {string} file Executable that was requested.
 * @param {...unknown} args Arguments and the callback.
 * @returns {{ kill: () => void }} A handle that does nothing.
 */
export function execFile(file, ...args) {
  const callback = args.pop();

  if (typeof callback === 'function') {
    queueMicrotask(() => callback(unavailable(file)));
  }

  return { kill() {} };
}

/**
 * `child_process.execFileSync` replacement.
 *
 * @param {string} file Executable that was requested.
 * @param {string[]} [args] Arguments.
 * @returns {string} The command output for the commands the browser can answer.
 */
export function execFileSync(file, args = []) {
  if (file === 'reg') return queryRegistry(args);

  throw unavailable(file);
}
