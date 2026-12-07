#!/usr/bin/env node
/**
 * Round-trips every level file through the `ricochet` CLI and asserts the
 * re-encoded bytes are identical to the source.
 *
 *   ricochet decode <file> -o temp/rt/out.json
 *   ricochet encode temp/rt/out.json -o temp/rt/back.bin --no-compress
 *
 * The `.Ricochet*` files ship as plain text, so a correct codec must reproduce
 * them byte-for-byte. Reads from `extracted/`, writes to `temp/`.
 *
 * @module test/roundtrip-ricochet
 */
import { readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buffersMatch, hashBuffer, shortHash } from '../src/builders/utils/hash.js';
import {
  c,
  glyph,
  formatBytes,
  printSection,
  printField,
  printResult,
  createProgress,
} from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');
const ROUNDS = join(ROOT, 'extracted/assets/Resources/Rounds');
const SANDBOX = join(ROOT, 'temp/rt-ricochet');

const LEVEL_EXTENSIONS = ['.ricocheti', '.ricochet', '.ricochetlw'];

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

export async function run() {
  const started = performance.now();
  printSection('ricochet', 'decode → encode round-trip of every level file');

  let entries;
  try {
    entries = readdirSync(ROUNDS, { withFileTypes: true });
  } catch {
    console.log(`  ${c.red(glyph.fail)} ${c.red(`No level files found in ${ROUNDS}`)}`);
    return { title: 'ricochet', passed: 0, failed: 1, elapsed: 0 };
  }
  if (entries.length === 0) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(`No level files found in ${ROUNDS}`)}`);
    return { title: 'ricochet', passed: 0, failed: 1, elapsed: 0 };
  }

  rmSync(SANDBOX, { recursive: true, force: true });
  mkdirSync(SANDBOX, { recursive: true });

  const files = walk(ROUNDS).filter((file) =>
    LEVEL_EXTENSIONS.some((ext) => file.toLowerCase().endsWith(ext)),
  );

  const jsonPath = join(SANDBOX, 'out.json');
  const backPath = join(SANDBOX, 'back.bin');

  const progress = createProgress(files.length);
  let passed = 0;
  let failed = 0;
  let totalBytes = 0;
  /** @type {string[]} */
  const failures = [];

  for (const [index, file] of files.entries()) {
    const name = relative(ROUNDS, file);
    progress.tick(index + 1, name);

    const original = readFileSync(file);
    totalBytes += original.length;

    try {
      execFileSync('node', [CLI, 'ricochet', 'decode', file, '-o', jsonPath], { stdio: 'ignore' });
      execFileSync('node', [CLI, 'ricochet', 'encode', jsonPath, '-o', backPath, '--no-compress'], {
        stdio: 'ignore',
      });

      const back = readFileSync(backPath);

      // Compare the SHA-256 digests instead of the raw buffers: it is the same
      // contract (identical bytes) but goes through the shared hash layer.
      if (await buffersMatch(original, back)) {
        passed += 1;
      } else {
        failed += 1;
        const n = Math.min(original.length, back.length);
        let i = 0;
        while (i < n && original[i] === back[i]) i += 1;
        const before = shortHash(await hashBuffer(original));
        const after = shortHash(await hashBuffer(back));
        failures.push(`${name} @${i} (${original.length}->${back.length}, ${before} != ${after})`);
      }
    } catch (error) {
      failed += 1;
      failures.push(`${name}: ${error.message}`);
    }
  }

  progress.clear();

  for (const failure of failures) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
  }

  const elapsed = performance.now() - started;
  printField('files', `${files.length} (${formatBytes(totalBytes)})`);
  printResult({ passed, failed, elapsed });

  return { title: 'ricochet', passed, failed, elapsed };
}

// Allow running this file directly (`node test/roundtrip-ricochet.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
