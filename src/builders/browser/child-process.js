/**
 * `node:child_process` in the window.
 *
 * The browser build never runs a child process: the two callers (`movies` and
 * `typecheck`) are optional steps that are turned off when the builder runs in
 * the webview. Failing with `ENOENT` keeps the same error shape the Node code
 * already handles when `ffmpeg` or `tsc` is not installed.
 *
 * @module builders/browser/child-process
 */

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
 * @returns {never} Always throws.
 */
export function execFileSync(file) {
  throw unavailable(file);
}
