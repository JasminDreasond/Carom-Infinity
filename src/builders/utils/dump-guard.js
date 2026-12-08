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
 * @property {number} total Number of files found in `dump/assets/`.
 * @property {number} accepted Files whose hash is part of the allow-list.
 * @property {number} expected Number of hashes in `hashes.js`.
 * @property {string[]} ignored Files removed from `dump/assets/` (unknown hash).
 * @property {string[]} missing Hashes from `hashes.js` that were never seen.
 */

/**
 * Hashes every file in `dump/assets/` and keeps only the ones that belong to a
 * valid Ricochet Infinity installation.
 *
 * Only the files that came from `data.dat` are considered: the JSON manifests
 * under `dump/data/` are generated from them and are never hashed. A file is
 * accepted when its SHA-256 digest is present in [`hashes.js`](../hashes.js).
 * Anything else is deleted from `dump/assets/` and reported back in
 * {@link DumpVerification.ignored}, so the caller can tell the user exactly
 * what was dropped.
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

  // Only the files that came from `data.dat` are validated. `dump/data/` holds
  // generated JSON and must never be hashed or deleted here.
  const files = walkFiles(config.outDir);

  for (const file of files) {
    const digest = await hashFile(file);

    if (allowed.has(digest)) {
      used.add(digest);
      continue;
    }

    await unlink(file);
    ignored.push(toPosixRelative(config.outDir, file));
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

  // 2. How many optional hashes were left behind (never matched a file).
  const optional = report.missing.length;
  if (optional === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.expected} known hash(es) were used`,
    );
  } else {
    blogger.log(`  ${style.yellow(symbols.warning)} ${optional} optional hash(es) were not used`);
  }
}

/**
 * Throws when the dump is incomplete, deleting `dump/` and `extracted/` first.
 *
 * A dump is complete when every hash in [`hashes.js`](../hashes.js) was seen at
 * least once while scanning `dump/`. A single missing hash means the game files
 * are not the ones this build expects, so the scratch folders are wiped and the
 * user is left with a single, actionable error.
 *
 * @param {BuildConfig} config
 * @param {DumpVerification} report
 * @returns {Promise<void>}
 * @throws {Error} When at least one expected hash was never produced.
 */
export async function assertDumpComplete(config, report) {
  if (report.missing.length === 0) return;

  await rm(config.dumpDir, { recursive: true, force: true });
  await rm(config.extractedDir, { recursive: true, force: true });

  const sample = report.missing.slice(0, 5).join(', ');
  const suffix = report.missing.length > 5 ? ', …' : '';

  throw new Error(
    `The dump is corrupted: ${report.missing.length} expected file(s) are missing ` +
      `(${sample}${suffix}).\n` +
      'The generated files do not match a valid Ricochet Infinity installation. ' +
      'Both dump/ and extracted/ were deleted.',
  );
}
