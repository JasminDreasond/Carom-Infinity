import { rm, unlink } from 'node:fs/promises';

import { blogger, style, symbols } from '../../logger.js';
import { gameFileHashes } from '../hashes.js';
import { toPosixRelative, walkFiles } from './fs-utils.js';
import { hashFile } from './hash.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} DumpVerification
 * @property {number} total Number of source files inspected.
 * @property {number} accepted Files whose hash is part of the allow-list.
 * @property {number} expected Number of hashes in `hashes.js`.
 * @property {string[]} ignored Source files with an unknown hash.
 * @property {string[]} missing Hashes from `hashes.js` that were never seen.
 */

/**
 * Removes every extracted file that does not belong to a valid Ricochet
 * Infinity installation.
 *
 * This runs **before** the builders: a file whose SHA-256 digest is not in
 * [`hashes.js`](../hashes.js) is deleted from `config.assetsDir`, so neither
 * the copied asset (`dump/assets/`) nor the JSON decoded from it
 * (`dump/data/`) is ever produced.
 *
 * The **source** tree is validated, not `dump/assets/`: most formats
 * (`.BrickStyleSheet`, `.PowerUp`, `.txt`, ...) are decoded into JSON under
 * `dump/data/` instead of being copied, so hashing the output would silently
 * skip them.
 *
 * The function never throws for a corrupt dump: it returns the list of hashes
 * that were never seen in {@link DumpVerification.missing} and lets the caller
 * decide what to do (see {@link assertDumpComplete}).
 *
 * @param {BuildConfig} config
 * @returns {Promise<DumpVerification>}
 */
export async function verifyDump(config) {
  const allowed = new Set(gameFileHashes);
  const used = new Set();
  /** @type {string[]} */
  const ignored = [];

  // Validate the extracted game files, not `dump/assets/`: text formats are
  // decoded into `dump/data/` and never reach the output folder.
  const files = walkFiles(config.assetsDir);

  for (const file of files) {
    const digest = await hashFile(file);

    if (allowed.has(digest)) {
      used.add(digest);
      continue;
    }

    // Drop the foreign file from the source so no builder ever sees it. This
    // keeps both `dump/assets/` and `dump/data/` free of unknown files.
    await unlink(file);
    ignored.push(toPosixRelative(config.assetsDir, file));
  }

  const missing = [...allowed].filter((digest) => !used.has(digest));

  return {
    total: files.length,
    accepted: used.size,
    expected: allowed.size,
    ignored,
    missing,
  };
}

/**
 * Prints the result of {@link verifyDump}.
 *
 * @param {DumpVerification} report
 * @returns {void}
 */
export function reportDumpVerification(report) {
  blogger.log(style.bold(style.cyan('Dump integrity')));

  // 1. Was the whole directory consumed by the allow-list?
  if (report.ignored.length === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.total} file(s) match a known game hash`,
    );
  } else {
    blogger.log(
      `  ${style.yellow(symbols.warning)} ${report.ignored.length} of ${report.total} file(s) ignored (unknown hash):`,
    );
    for (const file of report.ignored) {
      blogger.log(`      ${style.gray(file)}`);
    }
  }

  // 2. The reference list is the Reflexive build. Other distributions ship a subset of those files, so a missing hash is expected
  //    and must not fail the build.
  if (report.missing.length === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.expected} known hash(es) were used`,
    );
  } else {
    blogger.log(
      `  ${style.gray(symbols.info)} ${report.missing.length} known hash(es) not shipped by this version`,
    );
  }
}

/**
 * Throws when the dump is not a Ricochet Infinity installation at all.
 *
 * The reference hash list is the Reflexive build. Other distributions
 * ship a subset of those files, so missing hashes are expected and
 * do not fail the build. Only a dump where **nothing** matched is rejected.
 *
 * @param {BuildConfig} config
 * @param {DumpVerification} report
 * @returns {Promise<void>}
 * @throws {Error} When no extracted file matched a known game hash.
 */
export async function assertDumpComplete(config, report) {
  if (report.accepted > 0) return;

  await rm(config.dumpDir, { recursive: true, force: true });
  await rm(config.extractedDir, { recursive: true, force: true });

  throw new Error(
    'The dump is corrupted: none of the extracted files match a known game hash.\n' +
      'The generated files do not match a valid Ricochet Infinity installation. ' +
      'Both dump/ and extracted/ were deleted.',
  );
}
