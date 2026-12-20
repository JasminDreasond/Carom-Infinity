/**
 * Shared switches for the checks that need a built `dump/`.
 *
 * Most of the suite degrades to a skip when the game is not installed, which is
 * what makes `npm test` usable on a fresh clone. That is also a trap: a CI job
 * that forgets to build would stay green with the three layers empty.
 *
 * `--require-dump` (or `RI_REQUIRE_DUMP=1`) turns the skip into a failure, so
 * a pipeline can assert that the layers really ran:
 *
 * ```sh
 * npm test -- --require-dump
 * ```
 *
 * @module test/lib/env
 */

/**
 * Whether `--require-dump` was passed.
 *
 * @param {string[]} [argv] Arguments to read; defaults to `process.argv`.
 * @returns {boolean} `true` when a missing dump must fail the run.
 */
export function requireDumpEnabled(argv = process.argv.slice(2)) {
  if (argv.includes('--require-dump')) return true;

  const value = process.env.RI_REQUIRE_DUMP;
  if (value === undefined || value.trim() === '') return false;

  return !['0', 'false', 'no', 'off'].includes(value.trim().toLowerCase());
}

/**
 * Fails when the caller asked for the dump and it is missing.
 *
 * @param {string} label Name of the check, used in the message.
 * @returns {void}
 * @throws {Error} When `--require-dump` is set.
 */
export function requireDump(label) {
  if (!requireDumpEnabled()) return;

  throw new Error(
    `${label}: the dump is missing and --require-dump was passed.\n` +
      'Run `npm run build` before the test suite.',
  );
}
