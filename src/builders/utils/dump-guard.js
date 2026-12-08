import { rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';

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
 * Hashes every file extracted from `data.dat` and keeps only the ones that
 * belong to a valid Ricochet Infinity installation.
 *
 * The **source** tree (`config.assetsDir`) is validated, not `dump/assets/`:
 * most formats (`.BrickStyleSheet`, `.PowerUp`, `.txt`, ...) are decoded into
 * JSON under `dump/data/` instead of being copied, so hashing the output would
 * silently skip them. A file is accepted when its SHA-256 digest is present in
 * [`hashes.js`](../hashes.js); anything else is reported in
 * {@link DumpVerification.ignored} and, when it produced an output file, that
 * file is removed from `dump/assets/`.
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

    const relative = toPosixRelative(config.assetsDir, file);
    ignored.push(relative);

    // Best effort: drop the decoded output too, when the file was copied as-is.
    await unlink(join(config.outDir, relative)).catch(() => {});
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
