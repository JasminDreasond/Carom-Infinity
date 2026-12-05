import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { fileExists, toPosixRelative, walkFiles } from './fs-utils.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/** Every public asset URL emitted by the builders starts with this prefix. */
const ASSET_PREFIX = 'assets/';

/**
 * @typedef {object} BrokenReference
 * @property {string} url Asset URL as written in the JSON manifest.
 * @property {string} json Manifest (relative to `data/`) that points at it.
 */

/**
 * @typedef {object} LevelStats
 * @property {number} packs Number of level pack files in `data/levels`.
 * @property {number} rounds Total number of rounds across every pack.
 */

/**
 * @typedef {object} ItemCount
 * @property {string} file Manifest file name, relative to `data/`.
 * @property {number} count Number of entries stored in the manifest.
 */

/**
 * @typedef {object} ValidationReport
 * @property {number} dataFiles Number of JSON manifests inspected.
 * @property {number} references Number of asset URLs found.
 * @property {BrokenReference[]} missing References that do not resolve to a file.
 * @property {string[]} orphans Files under `public/assets` never referenced.
 * @property {LevelStats} levels Level pack and round counters.
 * @property {ItemCount[]} items Number of entries stored in each manifest.
 */

/**
 * Recursively collects every string value contained in `value`.
 *
 * @param {unknown} value
 * @param {string[]} [out]
 * @returns {string[]}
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
 * Counts how many entries a parsed manifest holds.
 *
 * @param {unknown} value
 * @returns {number}
 */
function countEntries(value) {
  if (Array.isArray(value)) return value.length;
  if (value !== null && typeof value === 'object') return Object.keys(value).length;
  return 0;
}

/**
 * Counts the level packs and rounds stored under `data/levels`.
 *
 * @param {string} levelsDir Absolute path to the `data/levels` folder.
 * @returns {Promise<LevelStats>}
 */
async function countLevels(levelsDir) {
  let entries;
  try {
    entries = await fs.readdir(levelsDir, { withFileTypes: true });
  } catch {
    return { packs: 0, rounds: 0 };
  }

  let packs = 0;
  let rounds = 0;

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;

    packs += 1;

    try {
      const parsed = JSON.parse(await fs.readFile(path.join(levelsDir, entry.name), 'utf8'));
      if (parsed === null || typeof parsed !== 'object') continue;

      if (typeof parsed.roundCount === 'number') {
        rounds += parsed.roundCount;
      } else if (Array.isArray(parsed.rounds)) {
        rounds += parsed.rounds.length;
      }
    } catch {
      // A malformed pack is already reported by the asset pass; skip it here.
    }
  }

  return { packs, rounds };
}

/**
 * Counts the entries stored in every top-level manifest in `data/`.
 *
 * @param {string} dataDir Absolute path to the `data` folder.
 * @returns {Promise<ItemCount[]>}
 */
async function countItems(dataDir) {
  let entries;
  try {
    entries = await fs.readdir(dataDir, { withFileTypes: true });
  } catch {
    return [];
  }

  /** @type {ItemCount[]} */
  const counts = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;

    try {
      const parsed = JSON.parse(await fs.readFile(path.join(dataDir, entry.name), 'utf8'));
      counts.push({ file: entry.name, count: countEntries(parsed) });
    } catch {
      counts.push({ file: entry.name, count: 0 });
    }
  }

  counts.sort((a, b) => a.file.localeCompare(b.file));
  return counts;
}

/**
 * Cross-checks every JSON manifest in `data/` against the files that actually
 * exist in `public/assets`.
 *
 * It answers two questions:
 *   1. Does every `assets/...` URL point at a file that exists?
 *   2. Is every file in `public/assets` referenced by at least one manifest?
 *
 * @param {BuildConfig} config
 * @returns {Promise<ValidationReport>}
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

  /** @type {Map<string, Set<string>>} */
  const referenced = new Map();
  /** @type {BrokenReference[]} */
  const missing = [];
  let references = 0;

  for (const dataFile of dataFiles) {
    const jsonName = toPosixRelative(config.dataDir, dataFile);

    /** @type {unknown} */
    let parsed;
    try {
      parsed = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      missing.push({ url: `<invalid JSON: ${reason}>`, json: jsonName });
      continue;
    }

    for (const value of collectStrings(parsed)) {
      if (!value.startsWith(ASSET_PREFIX)) continue;

      const relative = value.slice(ASSET_PREFIX.length);
      const key = relative.split(path.sep).join('/');

      let sources = referenced.get(key);
      if (sources === undefined) {
        sources = new Set();
        referenced.set(key, sources);
      }
      sources.add(jsonName);
      references += 1;

      if (!(await fileExists(path.join(config.outDir, relative)))) {
        missing.push({ url: value, json: jsonName });
      }
    }
  }

  /** @type {string[]} */
  const orphans = [];
  for (const fullPath of walkFiles(config.outDir)) {
    const relative = toPosixRelative(config.outDir, fullPath);
    if (!referenced.has(relative)) orphans.push(relative);
  }

  const levels = await countLevels(path.join(config.dataDir, 'levels'));
  const items = await countItems(config.dataDir);

  return { dataFiles: dataFiles.length, references, missing, orphans, levels, items };
}

/**
 * Runs {@link validateAssets} and prints a human readable report.
 *
 * @param {BuildConfig} config
 * @returns {Promise<ValidationReport>}
 */
export async function reportValidation(config) {
  const report = await validateAssets(config);

  blogger.log(
    `Validated ${report.references} asset reference(s) across ${report.dataFiles} JSON file(s).`,
  );

  if (report.missing.length === 0) {
    blogger.log('All asset references resolve to an existing file.');
  } else {
    blogger.error(`${report.missing.length} broken asset reference(s):`);
    for (const entry of report.missing) {
      blogger.error(`  - ${entry.url} (${entry.json})`);
    }
  }

  if (report.orphans.length === 0) {
    blogger.log('Every file in public/assets is referenced by a manifest.');
  } else {
    blogger.log(
      `${report.orphans.length} file(s) in public/assets are not referenced by any manifest:`,
    );
    for (const orphan of report.orphans) {
      blogger.log(`  - ${orphan}`);
    }
  }

  blogger.log(
    `Levels: ${report.levels.packs} pack(s), ${report.levels.rounds} level(s) in data/levels.`,
  );

  if (report.items.length > 0) {
    blogger.log(`Items registered per manifest (${report.items.length} file(s)):`);
    const width = Math.max(...report.items.map((item) => item.file.length));
    for (const item of report.items) {
      blogger.log(`  ${item.file.padEnd(width)}  ${item.count}`);
    }
  }

  return report;
}
