import { readFile, rm, stat, unlink } from 'node:fs/promises';

import { blogger, style, symbols } from '#utils/logger.js';
import { gameFileHashes } from '#builders/hashes.js';
import { toPosixRelative, walkFiles } from '#builders/utils/fs-utils.js';
import { hashBuffer } from '#builders/utils/hash.js';
import { isScc } from '#builders/utils/scc.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * A file rejected by the allow-list.
 *
 * @typedef {object} IgnoredFile
 * @property {string} file Path relative to `config.assetsDir`, POSIX style.
 * @property {string} hash Lowercase hex SHA-256 digest of the rejected file.
 * @property {number} size Size of the rejected file in bytes.
 * @property {string} reason Why the file is not part of the reference build.
 */

/**
 * Well-known files that are created by the operating system or by the archive
 * tool, never by the game. Naming them turns a wall of digests into an
 * actionable report.
 *
 * @type {{ pattern: RegExp; reason: string }[]}
 */
const KNOWN_NOISE = [
  { pattern: /(^|\/)Thumbs\.db$/i, reason: 'Windows thumbnail cache' },
  { pattern: /(^|\/)desktop\.ini$/i, reason: 'Windows folder settings' },
  { pattern: /(^|\/)\.DS_Store$/, reason: 'macOS folder settings' },
  { pattern: /(^|\/)\._/, reason: 'macOS resource fork' },
  { pattern: /(^|\/)\.git(\/|$)/, reason: 'version control metadata' },
];

/**
 * Explains why a rejected file is not part of the reference build.
 *
 * @param {string} file Path relative to `config.assetsDir`, POSIX style.
 * @returns {string} Human readable explanation for a rejected file.
 */
function describeIgnored(file) {
  for (const { pattern, reason } of KNOWN_NOISE) {
    if (pattern.test(file)) return reason;
  }

  return 'not part of the reference build';
}

/**
 * Files that are accepted by their structure instead of their digest.
 *
 * The `vssver2.scc` indexes are generated per installation: they embed the
 * source-control root of the machine the game was built on, so no two copies
 * share a digest and a hash allow-list can never match them. They are still
 * safe to accept, because {@link isScc} checks the magic, the version and the
 * signature, and the `scc` builder re-parses every entry before writing it.
 *
 * @param {string} file Absolute path of the extracted file.
 * @param {Buffer} data File contents.
 * @returns {boolean} `true` when the file is a well-formed `.scc` index.
 */
function isTrustedByStructure(file, data) {
  return file.toLowerCase().endsWith('.scc') && isScc(data);
}

/**
 * Formats a byte count using binary units.
 *
 * @param {number} bytes Byte count.
 * @returns {string} `1234` -> `1.2 KB`.
 */
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }

  return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * Result of a dump integrity check.
 *
 * @typedef {object} DumpVerification
 * @property {number} total Number of source files inspected.
 * @property {number} accepted Files whose hash is part of the allow-list.
 * @property {number} structural Files accepted by {@link isTrustedByStructure}.
 * @property {number} expected Number of hashes in `hashes.js`.
 * @property {IgnoredFile[]} ignored Source files with an unknown hash.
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
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<DumpVerification>} The verification report.
 */
export async function verifyDump(config) {
  const allowed = new Set(gameFileHashes);
  const used = new Set();
  let structural = 0;
  /**
   * Files rejected by the allow-list.
   *
   * @type {IgnoredFile[]}
   */
  const ignored = [];

  // Validate the extracted game files, not `dump/assets/`: text formats are
  // decoded into `dump/data/` and never reach the output folder.
  const files = walkFiles(config.assetsDir);

  for (const file of files) {
    const data = await readFile(file);
    const digest = await hashBuffer(data);

    if (allowed.has(digest)) {
      used.add(digest);
      continue;
    }

    // The `vssver2.scc` indexes are generated per installation (they embed the
    // source-control root of the build machine), so no digest list can ever
    // match them. They are accepted by structure instead, which is what the
    // `scc` builder re-validates before writing them to `dump/data/scc/`.
    if (isTrustedByStructure(file, data)) {
      structural += 1;
      continue;
    }

    // Drop the foreign file from the source so no builder ever sees it. This
    // keeps both `dump/assets/` and `dump/data/` free of unknown files.
    const { size } = await stat(file);
    await unlink(file);

    const relative = toPosixRelative(config.assetsDir, file);
    ignored.push({ file: relative, hash: digest, size, reason: describeIgnored(relative) });
  }

  const missing = [...allowed].filter((digest) => !used.has(digest)).sort();

  return {
    total: files.length,
    accepted: used.size,
    structural,
    expected: allowed.size,
    ignored: ignored.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)),
    missing,
  };
}

/**
 * Prints the result of {@link verifyDump}.
 *
 * The report is intentionally verbose: it is the only place that explains why a
 * file was dropped, so every rejected path is printed with its digest, size and
 * the reason it does not belong to the reference build. The hashes that the
 * reference build ships but this installation does not are listed too, so a
 * missing file is as debuggable as an unexpected one.
 *
 * @param {DumpVerification} report The verification report to print.
 * @returns {void}
 */
export function reportDumpVerification(report) {
  blogger.log(style.bold(style.cyan('Dump integrity')));

  // The `.scc` indexes are generated per installation, so they are accepted by
  // structure instead of by digest (see `isTrustedByStructure`).
  if (report.structural > 0) {
    blogger.log(
      `  ${style.gray(symbols.bullet)} ${report.structural} .scc index(es) accepted by structure`,
    );
  }

  // 1. Was the whole directory consumed by the allow-list?
  if (report.ignored.length === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.total} file(s) match a known game hash`,
    );
  } else {
    blogger.log(
      `  ${style.yellow(symbols.warning)} ${report.ignored.length} of ${report.total} file(s) ignored (unknown hash):`,
    );

    const width = Math.max(...report.ignored.map((entry) => entry.file.length));

    for (const entry of report.ignored) {
      blogger.log(
        `      ${style.white(entry.file.padEnd(width))}  ` +
          `${style.gray(`sha256:${entry.hash}`)}  ` +
          `${style.gray(formatBytes(entry.size).padStart(9))}  ` +
          `${style.gray(entry.reason)}`,
      );
    }

    // Group the reasons so a wall of files still reads as a summary.
    /**
     * Number of files rejected for each reason.
     *
     * @type {Map<string, number>}
     */
    const reasons = new Map();
    for (const entry of report.ignored) {
      reasons.set(entry.reason, (reasons.get(entry.reason) ?? 0) + 1);
    }

    const summary = [...reasons].map(([reason, count]) => `${count} × ${reason}`).join(', ');

    blogger.log(`      ${style.gray(`${symbols.arrow} ${summary}`)}`);
  }

  // 2. The reference list is the Reflexive build. Other distributions ship a subset of those files, so a missing hash is expected
  //    and must not fail the build.
  if (report.missing.length === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${report.expected} known hash(es) were used`,
    );
  } else {
    blogger.log(
      `  ${style.gray(symbols.info)} ${report.missing.length} known hash(es) not shipped by this version:`,
    );

    for (const digest of report.missing) {
      blogger.log(`      ${style.gray(digest)}`);
    }
  }
}

/**
 * Throws when the dump is not a Ricochet Infinity installation at all.
 *
 * The reference hash list is the Reflexive build. Other distributions
 * ship a subset of those files, so missing hashes are expected and
 * do not fail the build. Only a dump where **nothing** matched is rejected.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {DumpVerification} report The verification report to inspect.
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
