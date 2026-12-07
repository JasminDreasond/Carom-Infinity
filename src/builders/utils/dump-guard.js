import { rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger, style, symbols } from '../../logger.js';
import { gameFileHashes } from '../hashes.js';
import { toPosixRelative, walkFiles } from './fs-utils.js';
import { hashFile } from './hash.js';
import { HASH_MANIFEST_NAME } from './validate.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * Files below this folder are kept in `dump/` but never validated: the
 * source-control indexes are optional and may legitimately differ between
 * installations.
 */
const OPTIONAL_PREFIX = 'data/scc/';

/**
 * @typedef {object} DumpVerification
 * @property {number} total Number of files found in `dump/`.
 * @property {number} accepted Files whose hash is part of the allow-list.
 * @property {number} optional Files kept without being validated (`data/scc/`).
 * @property {string[]} ignored Files removed from `dump/` (unknown hash).
 * @property {string[]} missing Hashes from `hashes.js` that were never seen.
 */

/**
 * @param {string} file Path relative to `dump/`, POSIX style.
 * @returns {boolean} `true` when the file is optional and must not be validated.
 */
function isOptional(file) {
  return file.replace(/\\/g, '/').startsWith(OPTIONAL_PREFIX);
}

/**
 * Hashes every file in `dump/` and keeps only the ones that belong to a valid
 * Ricochet Infinity installation.
 *
 * A file is accepted when its SHA-256 digest is present in
 * [`hashes.js`](../hashes.js). Anything else is deleted from `dump/` and
 * reported back in {@link DumpVerification.ignored}, so the caller can tell the
 * user exactly what was dropped.
 *
 * Files below `data/scc/` are always kept and never validated: they are
 * optional for the dump to be considered valid.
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
  let optional = 0;

  const manifest = join(config.dumpDir, HASH_MANIFEST_NAME);
  const files = walkFiles(config.dumpDir).filter((file) => file !== manifest);

  for (const file of files) {
    const relative = toPosixRelative(config.dumpDir, file);

    if (isOptional(relative)) {
      optional += 1;
      continue;
    }

    const digest = await hashFile(file);

    if (allowed.has(digest)) {
      used.add(digest);
      continue;
    }

    await unlink(file);
    ignored.push(relative);
  }

  const missing = [...allowed].filter((digest) => !used.has(digest));

  return { total: files.length, accepted: used.size, optional, ignored, missing };
}

/**
 * Prints the result of {@link verifyDump}.
 *
 * @param {DumpVerification} report
 * @returns {void}
 */
export function reportDumpVerification(report) {
  blogger.log(style.bold(style.cyan('Dump integrity')));

  if (report.ignored.length === 0) {
    const optional = report.optional > 0 ? ` (${report.optional} optional)` : '';
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.total} file(s) match a known game hash${optional}`,
    );
    return;
  }

  blogger.log(
    `  ${style.yellow(symbols.warning)} ${report.ignored.length} of ${report.total} file(s) ignored (unknown hash):`,
  );
  for (const file of report.ignored) {
    blogger.log(`      ${style.gray(file)}`);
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
