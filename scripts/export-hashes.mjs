#!/usr/bin/env node
/**
 * Exports `dump/hash.json` as flat JSON arrays of hashes.
 *
 * The build writes `dump/hash.json` as `{ algorithm, count, files: [...] }` so
 * it can be packed into `r-dump.dat` next to the files it describes. Consumers
 * that only need the list of hashes (CI caches, integrity checks, a CDN
 * manifest, ...) can run this command to get plain arrays of strings instead:
 *
 *   npm run hashes
 *   npm run hashes -- --input other/hash.json --output other.json
 *
 * Two disjoint files are written (in `dump/` by default):
 *
 * - `hashes.json` — every digest **except** the `.scc` ones.
 * - `hashes.scc.json` — only the digests of the `.scc` files.
 *
 * Both outputs are flat, sorted `string[]` of lowercase hex digests, so they can
 * be diffed and consumed without knowing the wrapper shape. A digest appears in
 * exactly one of them.
 *
 * @module scripts/export-hashes
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { logError, logInfo, style } from '../src/utils/logger.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Default location of the manifest written by the build. */
const DEFAULT_INPUT = join(ROOT, 'dump', 'hash.json');

/** Default location of the exported array. */
const DEFAULT_OUTPUT = join(ROOT, 'dump', 'hashes.json');

/** Suffix of the entries that belong to the SCC export. */
const SCC_SUFFIX = '.scc';

const USAGE = `Usage: npm run hashes -- [options]

Options:
  -i, --input <path>   Manifest to read (default: dump/hash.json).
  -o, --output <path>  Array to write (default: dump/hashes.json).
  -h, --help           Show this message.

A second file ("<output>.scc.json") receives only the data/scc/ digests.`;

/**
 * @param {string[]} argv
 * @returns {{ input: string; output: string; help: boolean }}
 * @throws {Error} When a flag is missing its value.
 */
function parseArgs(argv) {
  const options = { input: DEFAULT_INPUT, output: DEFAULT_OUTPUT, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-i' || arg === '--input') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a path.`);
      options.input = resolve(process.cwd(), value);
      index += 1;
    } else if (arg === '-o' || arg === '--output') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a path.`);
      options.output = resolve(process.cwd(), value);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

/**
 * @typedef {object} ManifestEntry
 * @property {string} file Path relative to `dump/`.
 * @property {string} hash Lowercase hex digest.
 * @property {number} size Size of the file in bytes.
 */

/**
 * @param {unknown} value
 * @returns {ManifestEntry[]}
 * @throws {TypeError} When the manifest does not have the expected shape.
 */
function toEntries(value) {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('Invalid manifest: expected a JSON object.');
  }

  const files = /** @type {{ files?: unknown }} */ (value).files;

  if (!Array.isArray(files)) {
    throw new TypeError('Invalid manifest: missing the "files" array.');
  }

  return files.map((entry) => {
    if (entry === null || typeof entry !== 'object') {
      throw new TypeError('Invalid manifest: every entry must be an object.');
    }

    const { file, hash, size } = /** @type {Record<string, unknown>} */ (entry);

    if (typeof file !== 'string' || typeof hash !== 'string') {
      throw new TypeError('Invalid manifest: every entry needs a "file" and a "hash".');
    }

    return { file, hash, size: typeof size === 'number' ? size : 0 };
  });
}

/**
 * @param {string} file
 * @returns {string} `hashes.json` -> `hashes.scc.json`.
 */
function sccOutputPath(file) {
  const extension = extname(file);
  const name = basename(file, extension);
  return join(dirname(file), `${name}.scc${extension}`);
}

/**
 * @param {string} file
 * @param {string[]} hashes
 * @returns {Promise<void>}
 */
async function writeHashes(file, hashes) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(hashes, null, 2)}\n`, 'utf8');
  logInfo(`Exported ${style.bold(String(hashes.length))} hash(es) to ${style.gray(file)}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(USAGE);
    return;
  }

  let raw;
  try {
    raw = await readFile(options.input, 'utf8');
  } catch {
    throw new Error(`Could not read ${options.input}. Run the build first.`);
  }

  const entries = toEntries(JSON.parse(raw));

  // The two exports are disjoint: the SCC digests live only in the `.scc.json`
  // file, so a consumer never has to de-duplicate them.
  const scc = [];
  const all = [];

  for (const entry of entries) {
    const isScc = entry.file.toLowerCase().endsWith(SCC_SUFFIX);
    (isScc ? scc : all).push(entry.hash);
  }

  all.sort();
  scc.sort();

  await writeHashes(options.output, all);
  await writeHashes(sccOutputPath(options.output), scc);
}

main().catch((error) => {
  logError(style.bold('Could not export the hashes'));
  console.error(`  ${style.red(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
});
