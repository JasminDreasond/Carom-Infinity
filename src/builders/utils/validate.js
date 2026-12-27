import { open, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, posix, extname, relative as relativePath, sep } from 'node:path';

import { blogger, style, symbols } from '#utils/logger.js';
import { extractRounds } from '#builders/json/levels.js';
import {
  fileExists,
  stripExtension,
  toPosixRelative,
  walkFiles,
} from '#builders/utils/fs-utils.js';
import { DEFAULT_HASH_ALGORITHM, hashBuffer, hashFile } from '#builders/utils/hash.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/** Every public asset URL emitted by the builders starts with this prefix. */
const ASSET_PREFIX = 'assets/';

/** Audio files copied verbatim into `dump/assets` by the audio builder. */
const AUDIO_EXTENSIONS = new Set(['.ogg', '.wav']);

/** Name of the hash manifest, written at the root of `dump/`. */
export const HASH_MANIFEST_NAME = 'hash.json';

/** First bytes of a PNG file, used to validate the decoded sprites. */
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Checks whether a file exists and is empty.
 *
 * @param {string} target Path to inspect.
 * @returns {Promise<boolean>} `true` when `target` exists and is empty.
 */
async function isEmptyFile(target) {
  try {
    return (await stat(target)).size === 0;
  } catch {
    return false;
  }
}

/**
 * Checks whether a file starts with the PNG signature.
 *
 * @param {string} target Path to inspect.
 * @returns {Promise<boolean>} `true` when `target` starts with the PNG signature.
 */
async function isPng(target) {
  let handle;

  try {
    handle = await open(target, 'r');
    const header = Buffer.alloc(PNG_SIGNATURE.length);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);

    return bytesRead === header.length && header.equals(PNG_SIGNATURE);
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}

/**
 * A manifest URL that does not resolve to a file.
 *
 * @typedef {object} BrokenReference
 * @property {string} url Asset URL as written in the JSON manifest.
 * @property {string} json Manifest (relative to `data/`) that points at it.
 */

/**
 * Level pack and round counters.
 *
 * @typedef {object} LevelStats
 * @property {number} packs Number of level pack files in `data/levels`.
 * @property {number} rounds Total number of rounds across every pack.
 */

/**
 * Number of entries in one manifest folder.
 *
 * @typedef {object} ItemCount
 * @property {string} file Manifest file name, relative to `data/`.
 * @property {number} count Number of entries stored in the manifest.
 */

/**
 * Coverage of one mirrored folder.
 *
 * @typedef {object} CoverageGroup
 * @property {string} label Human readable name of the mirrored folder.
 * @property {string} source Absolute source directory (inside `extracted/assets`).
 * @property {string} output Absolute output directory (inside `dump/assets`).
 * @property {number} total Number of source files considered.
 * @property {string[]} missing Source files with no matching output file.
 * @property {string[]} mismatched Source files whose output is not valid.
 */

/**
 * Source-to-output coverage of `extracted/assets`.
 *
 * @typedef {object} CoverageReport
 * @property {CoverageGroup[]} groups One entry per mirrored folder.
 * @property {number} total Number of source files considered.
 * @property {number} missing Number of source files with no output file.
 * @property {number} mismatched Number of files whose output is not valid.
 */

/**
 * Digest of one file in `dump/`.
 *
 * @typedef {object} HashEntry
 * @property {string} file Path relative to `dump/`, always POSIX style.
 * @property {string} hash Lowercase hex digest of the file contents.
 * @property {number} size Size of the file in bytes.
 */

/**
 * Digest manifest written to `dump/hash.json`.
 *
 * @typedef {object} HashManifest
 * @property {string} algorithm Digest used for every entry.
 * @property {number} count Number of hashed files.
 * @property {HashEntry[]} files One entry per file, sorted by path.
 */

/**
 * Options for {@link writeHashManifest}.
 *
 * @typedef {object} HashManifestOptions
 * @property {boolean} [minify] When `true`, `hash.json` is written without whitespace.
 */

/**
 * Result of a full validation run.
 *
 * @typedef {object} ValidationReport
 * @property {number} dataFiles Number of JSON manifests inspected.
 * @property {number} references Number of asset URLs found.
 * @property {number} uniqueAssets Number of distinct asset files referenced.
 * @property {BrokenReference[]} missing References that do not resolve to a file.
 * @property {string[]} orphans Files under `dump/assets` never referenced.
 * @property {LevelStats} levels Level pack and round counters.
 * @property {ItemCount[]} items Number of entries stored in each manifest.
 * @property {CoverageReport} coverage Source-to-output coverage of `extracted/assets`.
 * @property {HashManifest} hashes Digest of every file written to `dump/`.
 */

/**
 * How one builder mirrors a source folder into `dump/assets`.
 *
 * @typedef {object} MirrorRule
 * @property {string} label Human readable name of the mirrored folder.
 * @property {string} source Absolute source directory.
 * @property {string} output Absolute output directory.
 * @property {Set<string> | null} extensions Lowercase extensions to consider.
 * @property {(relative: string) => string} mapOutput Output path for a source file.
 * @property {boolean} [skipEmpty] Ignore empty source files (placeholders).
 * @property {'hash' | 'png' | 'exists'} [verify] How the output is validated.
 */

/**
 * Recursively collects every string value contained in `value`.
 *
 * @param {unknown} value Value to walk.
 * @param {string[]} [out] Accumulator of strings.
 * @returns {string[]} Every string found in `value`.
 */
function collectStrings(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

/**
 * Counts the level packs and rounds stored under `data/levels`.
 *
 * Every pack is written to its own file, so a file is only counted as a pack
 * when it actually holds a level tree (the folder also stores the `_quests` and
 * `_packs` indexes, which are skipped by their leading underscore).
 *
 * @param {string} levelsDir Absolute path to the `data/levels` folder.
 * @returns {Promise<LevelStats>} Level pack and round counters.
 */
async function countLevels(levelsDir) {
  let packs = 0;
  let rounds = 0;

  for (const file of walkFiles(levelsDir)) {
    if (!file.toLowerCase().endsWith('.json')) continue;
    if (basename(file).startsWith('_')) continue;

    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (parsed === null || typeof parsed !== 'object') continue;

      packs += 1;
      rounds += extractRounds(parsed).length;
    } catch {
      // A malformed pack is already reported by the asset pass; skip it here.
    }
  }

  return { packs, rounds };
}

/**
 * Counts how many files every builder wrote below `data/`.
 *
 * Each builder owns one folder and stores one JSON file per entry, so the number
 * of files is the number of entries it registered.
 *
 * @param {string} dataDir Absolute path to the `data` folder.
 * @returns {Promise<ItemCount[]>} One entry per folder.
 */
async function countItems(dataDir) {
  let entries;
  try {
    entries = await readdir(dataDir, { withFileTypes: true });
  } catch {
    return [];
  }

  /**
   * Number of entries per folder.
   *
   * @type {ItemCount[]}
   */
  const counts = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    // Files whose name starts with `_` are indexes (e.g. `levels/_quests.json`),
    // not manifest entries, so they are not counted.
    const count = walkFiles(join(dataDir, entry.name)).filter((file) => {
      if (!file.toLowerCase().endsWith('.json')) return false;
      return !basename(file).startsWith('_');
    }).length;

    counts.push({ file: entry.name, count });
  }

  counts.sort((a, b) => a.file.localeCompare(b.file));
  return counts;
}

/**
 * Describes how every builder mirrors `extracted/assets` into `dump/assets`.
 *
 * Each rule maps a source folder to the folder the builder writes to, so the
 * validator can assert that every single source file produced an output file.
 *
 * `verify` decides how the output is checked once it exists:
 * - `'hash'` — the output is a byte-for-byte copy of the source, so the two
 *   digests must match.
 * - `'png'` — the output is a decoded image, so only the PNG signature is
 *   validated (the bytes are expected to differ).
 * - `'exists'` — the output is a re-encoded video, so only its presence is
 *   checked.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {MirrorRule[]} One rule per mirrored folder.
 */
function buildMirrorRules(config) {
  /**
   * Keeps the relative path unchanged.
   *
   * @param {string} relative Source path.
   * @returns {string} The same path.
   */
  const samePath = (relative) => relative;
  /**
   * Replaces the extension with `.png`.
   *
   * @param {string} relative Source path.
   * @returns {string} The PNG path.
   */
  const toPng = (relative) => `${stripExtension(relative)}.png`;
  /**
   * Flattens the path to its base name.
   *
   * @param {string} relative Source path.
   * @returns {string} The base name.
   */
  const flat = (relative) => posix.basename(relative);
  /**
   * Replaces the extension with `.mp4`.
   *
   * @param {string} relative Source path.
   * @returns {string} The MP4 path.
   */
  const toMp4 = (relative) => `${stripExtension(relative)}.mp4`;

  return [
    {
      label: 'sprites',
      source: join(config.assetsDir, 'Cache'),
      output: join(config.outDir, 'sprites'),
      extensions: new Set(['.frame', '.sequence']),
      mapOutput: toPng,
      verify: 'png',
    },
    {
      label: 'music',
      source: join(config.assetsDir, 'Music'),
      output: join(config.outDir, 'music'),
      extensions: AUDIO_EXTENSIONS,
      mapOutput: samePath,
      verify: 'hash',
    },
    {
      label: 'sounds',
      source: join(config.assetsDir, 'Sounds'),
      output: join(config.outDir, 'sounds'),
      extensions: AUDIO_EXTENSIONS,
      mapOutput: samePath,
      verify: 'hash',
    },
    {
      label: 'movies',
      source: join(config.assetsDir, 'Movies'),
      output: join(config.outDir, 'movies'),
      extensions: new Set(['.swf']),
      mapOutput: toMp4,
      skipEmpty: true,
      verify: 'exists',
    },
    {
      label: 'fonts',
      source: join(config.assetsDir, 'Resources', 'Fonts'),
      output: join(config.outDir, 'fonts'),
      extensions: new Set(['.ttf']),
      mapOutput: flat,
      verify: 'hash',
    },
  ];
}

/**
 * Decides whether the output of `rule` for `source` is valid.
 *
 * @param {MirrorRule} rule Rule that produced the file.
 * @param {string} source Absolute path of the source file.
 * @param {string} output Absolute path of the generated file.
 * @returns {Promise<boolean>} `true` when the output is valid.
 */
async function isValidOutput(rule, source, output) {
  if (rule.verify === 'png') return isPng(output);
  if (rule.verify === 'hash') return (await hashFile(source)) === (await hashFile(output));
  return true;
}

/**
 * Verifies that every file in `extracted/assets` produced a file in
 * `dump/assets`.
 *
 * Unlike {@link validateAssets}, which only checks that the manifests point at
 * existing files, this walks the *source* tree: a source file that no builder
 * ever copied or decoded shows up here even though no manifest references it.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<CoverageReport>} Coverage of every mirrored folder.
 */
async function checkCoverage(config) {
  /**
   * Coverage collected so far.
   *
   * @type {CoverageGroup[]}
   */
  const groups = [];
  let total = 0;
  let missing = 0;
  let mismatched = 0;

  for (const rule of buildMirrorRules(config)) {
    // `--skip-movies` intentionally leaves `movies/` empty.
    if (rule.label === 'movies' && config.skipMovies === true) continue;

    if (!(await fileExists(rule.source))) continue;

    const files = walkFiles(rule.source).filter((fullPath) => {
      if (rule.extensions === null) return true;
      return rule.extensions.has(extname(fullPath).toLowerCase());
    });

    if (files.length === 0) continue;

    /**
     * Source files with no output.
     *
     * @type {string[]}
     */
    const gaps = [];
    /**
     * Source files whose output is invalid.
     *
     * @type {string[]}
     */
    const changed = [];
    let considered = 0;

    for (const fullPath of files) {
      // Empty placeholders (e.g. `Movies/!none.swf`) have nothing to convert.
      if (rule.skipEmpty === true && (await isEmptyFile(fullPath))) continue;

      considered += 1;

      const relative = toPosixRelative(rule.source, fullPath);
      const expected = join(rule.output, rule.mapOutput(relative));

      if (!(await fileExists(expected))) {
        gaps.push(relative);
        continue;
      }

      // Sprites are decoded to PNG and movies are re-encoded, so only their
      // presence (and, for sprites, a valid PNG header) can be asserted.
      if (!(await isValidOutput(rule, fullPath, expected))) {
        changed.push(relative);
      }
    }

    total += considered;
    missing += gaps.length;
    mismatched += changed.length;
    groups.push({
      label: rule.label,
      source: rule.source,
      output: rule.output,
      total: considered,
      missing: gaps,
      mismatched: changed,
    });
  }

  return { groups, total, missing, mismatched };
}

/**
 * Hashes every file that came from `data.dat` and stores the result in
 * `dump/hash.json`.
 *
 * The whole extracted tree (`config.assetsDir`) is hashed, not just the files
 * that end up in `dump/assets/`. Most formats are decoded into JSON under
 * `dump/data/` (`.BrickStyleSheet`, `.PowerUp`, `.txt`, ...) instead of being
 * copied verbatim, so hashing the source is the only way to cover them.
 *
 * The manifest is written **inside** `dump/`, so it is packed into the
 * production archive (`r-dump.dat`) together with the files it describes.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {string} [algorithm] Digest algorithm.
 * @param {HashManifestOptions} [options] Serialisation options.
 * @returns {Promise<HashManifest>} The manifest that was written.
 */
export async function writeHashManifest(config, algorithm = DEFAULT_HASH_ALGORITHM, options = {}) {
  const target = join(config.dumpDir, HASH_MANIFEST_NAME);

  // Hash every file that came from `data.dat`, including the text formats that
  // are decoded into `dump/data/` instead of being copied to `dump/assets/`.
  const files = walkFiles(config.assetsDir);

  /**
   * One entry per hashed file.
   *
   * @type {HashEntry[]}
   */
  const entries = [];

  for (const file of files) {
    const data = await readFile(file);

    entries.push({
      file: toPosixRelative(config.assetsDir, file),
      hash: await hashBuffer(data, algorithm),
      size: data.length,
    });
  }

  entries.sort((a, b) => a.file.localeCompare(b.file));

  /**
   * Manifest to write.
   *
   * @type {HashManifest}
   */
  const manifest = { algorithm, count: entries.length, files: entries };

  // A production build ships `hash.json` inside `r-dump.dat`, so it is written
  // minified to keep the archive small. Development keeps it readable.
  const json =
    options.minify === true ? JSON.stringify(manifest) : JSON.stringify(manifest, null, 2);
  await writeFile(target, `${json}\n`, 'utf8');

  return manifest;
}

/**
 * Cross-checks every JSON manifest in `data/` against the files that actually
 * exist in `dump/assets`.
 *
 * It answers two questions:
 *   1. Does every `assets/...` URL point at a file that exists?
 *   2. Is every file in `dump/assets` referenced by at least one manifest?
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<ValidationReport>} The validation report.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function validateAssets(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('validateAssets: "config" must be a BuildConfig object.');
  }
  if (typeof config.dataDir !== 'string' || config.dataDir.length === 0) {
    throw new TypeError('validateAssets: "config.dataDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('validateAssets: "config.outDir" must be a non-empty string.');
  }

  const dataFiles = walkFiles(config.dataDir).filter((file) =>
    file.toLowerCase().endsWith('.json'),
  );

  /**
   * Asset path to the manifests that reference it.
   *
   * @type {Map<string, Set<string>>}
   */
  const referenced = new Map();
  /**
   * Broken references found so far.
   *
   * @type {BrokenReference[]}
   */
  const missing = [];
  let references = 0;

  for (const dataFile of dataFiles) {
    const jsonName = toPosixRelative(config.dataDir, dataFile);

    /**
     * Parsed manifest.
     *
     * @type {unknown}
     */
    let parsed;
    try {
      parsed = JSON.parse(await readFile(dataFile, 'utf8'));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      missing.push({ url: `<invalid JSON: ${reason}>`, json: jsonName });
      continue;
    }

    for (const value of collectStrings(parsed)) {
      if (!value.startsWith(ASSET_PREFIX)) continue;

      const relative = value.slice(ASSET_PREFIX.length);
      const key = relative.split(sep).join('/');

      let sources = referenced.get(key);
      if (sources === undefined) {
        sources = new Set();
        referenced.set(key, sources);
      }
      sources.add(jsonName);
      references += 1;

      if (!(await fileExists(join(config.outDir, relative)))) {
        missing.push({ url: value, json: jsonName });
      }
    }
  }

  /**
   * Files in `dump/assets` that no manifest references.
   *
   * @type {string[]}
   */
  const orphans = [];
  for (const fullPath of walkFiles(config.outDir)) {
    const relative = toPosixRelative(config.outDir, fullPath);
    if (!referenced.has(relative)) orphans.push(relative);
  }

  const levels = await countLevels(join(config.dataDir, 'levels'));
  const items = await countItems(config.dataDir);
  const coverage = await checkCoverage(config);
  const hashes = await writeHashManifest(config, DEFAULT_HASH_ALGORITHM, {
    minify: config.isProduction,
  });

  return {
    dataFiles: dataFiles.length,
    references,
    uniqueAssets: referenced.size,
    missing,
    orphans,
    levels,
    items,
    coverage,
    hashes,
  };
}

/**
 * Runs {@link validateAssets} and prints a human readable report.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<ValidationReport>} The validation report.
 */
export async function reportValidation(config) {
  const report = await validateAssets(config);

  blogger.log(style.bold(style.cyan('Validation')));
  blogger.log(
    `  ${style.gray(symbols.bullet)} ${report.references} asset reference(s) to ` +
      `${report.uniqueAssets} file(s) across ${report.dataFiles} JSON file(s)`,
  );

  if (report.missing.length === 0) {
    blogger.log(`  ${style.green(symbols.success)} All asset references resolve to a file`);
  } else {
    blogger.error(
      `  ${style.red(symbols.error)} ${report.missing.length} broken asset reference(s):`,
    );
    for (const entry of report.missing) {
      blogger.error(`      ${style.red(entry.url)} ${style.gray(`(${entry.json})`)}`);
    }
  }

  if (report.orphans.length === 0) {
    blogger.log(`  ${style.green(symbols.success)} Every file in dump/assets is referenced`);
  } else {
    blogger.log(
      `  ${style.yellow(symbols.warning)} ${report.orphans.length} file(s) in dump/assets are not referenced:`,
    );
    for (const orphan of report.orphans) {
      blogger.log(`      ${style.gray(orphan)}`);
    }
  }

  reportCoverage(report.coverage);

  blogger.log(
    `  ${style.gray(symbols.bullet)} Levels: ${style.bold(report.levels.packs)} pack(s), ${style.bold(report.levels.rounds)} level(s)`,
  );

  const manifest = relativePath(config.root, join(config.dumpDir, HASH_MANIFEST_NAME));

  blogger.log(
    `  ${style.gray(symbols.bullet)} Hashed ${style.bold(report.hashes.count)} file(s) into ` +
      `${style.gray(manifest)} (${report.hashes.algorithm})`,
  );

  if (report.items.length > 0) {
    blogger.log(style.bold(style.cyan('Items per manifest')));
    const width = Math.max(...report.items.map((item) => item.file.length));
    for (const item of report.items) {
      blogger.log(`  ${style.gray(item.file.padEnd(width))}  ${style.white(item.count)}`);
    }
  }

  return report;
}

/**
 * Prints how many files of `extracted/assets` reached `dump/assets` and, for the
 * folders that are copied verbatim, whether the copied bytes still match the
 * source (compared through their SHA-256 digest).
 *
 * @param {CoverageReport} coverage Coverage to report.
 * @returns {void}
 */
function reportCoverage(coverage) {
  if (coverage.groups.length === 0) return;

  if (coverage.missing === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${coverage.total} file(s) in extracted/assets were converted into dump/assets`,
    );
  } else {
    blogger.error(
      `  ${style.red(symbols.error)} ${coverage.missing} of ${coverage.total} file(s) in extracted/assets have no output:`,
    );

    for (const group of coverage.groups) {
      if (group.missing.length === 0) continue;

      blogger.error(
        `      ${style.bold(group.label)}: ${style.red(`${group.missing.length}/${group.total} missing`)}`,
      );
      for (const file of group.missing) {
        blogger.error(`        ${style.gray(file)}`);
      }
    }
  }

  reportInvalidOutputs(coverage);
}

/**
 * Prints the outputs that failed their integrity check (hash mismatch for the
 * copied folders, invalid PNG header for the decoded sprites).
 *
 * @param {CoverageReport} coverage Coverage to report.
 * @returns {void}
 */
function reportInvalidOutputs(coverage) {
  if (coverage.mismatched === 0) return;

  blogger.error(
    `  ${style.red(symbols.error)} ${coverage.mismatched} output file(s) failed their integrity check:`,
  );

  for (const group of coverage.groups) {
    if (group.mismatched.length === 0) continue;

    blogger.error(
      `      ${style.bold(group.label)}: ${style.red(`${group.mismatched.length} invalid`)}`,
    );
    for (const file of group.mismatched) {
      blogger.error(`        ${style.gray(file)}`);
    }
  }
}
