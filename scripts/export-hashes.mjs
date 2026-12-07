#!/usr/bin/env node
/**
 * Exports `dump/hash.json` as a flat JSON array of hashes in the project root.
 *
 * The build writes `dump/hash.json` as `{ algorithm, count, files: [...] }` so
 * it can be packed into `r-dump.dat` next to the files it describes. Consumers
 * that only need the list of hashes (CI caches, integrity checks, a CDN
 * manifest, ...) can run this command to get a plain array of strings instead:
 *
 *   npm run hashes
 *   npm run hashes -- --input other/hash.json --output other.json
 *
 * The output is always a flat `string[]` of lowercase hex digests, sorted so it
 * can be diffed and consumed without knowing the wrapper shape.
 *
 * @module scripts/export-hashes
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { logError, logInfo, style } from '../src/logger.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Default location of the manifest written by the build. */
const DEFAULT_INPUT = join(ROOT, 'dump', 'hash.json');

/** Default location of the exported array. */
const DEFAULT_OUTPUT = join(ROOT, 'hashes.json');

const USAGE = `Usage: npm run hashes -- [options]

Options:
  -i, --input <path>   Manifest to read (default: dump/hash.json).
  -o, --output <path>  Array to write (default: hashes.json).
  -h, --help           Show this message.`;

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
 * @param {unknown} value
 * @returns {string[]} Every digest in the manifest, sorted.
 * @throws {TypeError} When the manifest does not have the expected shape.
 */
function toHashes(value) {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('Invalid manifest: expected a JSON object.');
  }

  const files = /** @type {{ files?: unknown }} */ (value).files;

  if (!Array.isArray(files)) {
    throw new TypeError('Invalid manifest: missing the "files" array.');
  }

  return files
    .map((entry) => {
      if (entry === null || typeof entry !== 'object') {
        throw new TypeError('Invalid manifest: every entry must be an object.');
      }

      const hash = /** @type {Record<string, unknown>} */ (entry).hash;

      if (typeof hash !== 'string') {
        throw new TypeError('Invalid manifest: every entry needs a "hash" string.');
      }

      return hash;
    })
    .sort();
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

  const hashes = toHashes(JSON.parse(raw));

  await writeFile(options.output, `${JSON.stringify(hashes, null, 2)}\n`, 'utf8');

  logInfo(
    `Exported ${style.bold(String(hashes.length))} hash(es) to ${style.gray(options.output)}`,
  );
}

main().catch((error) => {
  logError(style.bold('Could not export the hashes'));
  console.error(`  ${style.red(error instanceof Error ? error.message : String(error))}`);
  process.exitCode = 1;
});
