#!/usr/bin/env node
/**
 * Round-trips the player profile through the `stats` CLI and asserts the
 * decompressed content is identical.
 *
 *   stats decode <Stats.dat> -o temp/stats.json
 *   stats encode temp/stats.json -o temp/stats_rt.dat
 *
 * The zlib stream is NOT compared: the retail file was produced by a 2007-era
 * zlib and no modern deflate level reproduces it byte-for-byte. The contract is
 * that the *content* survives the round-trip.
 *
 * The source `Stats.dat` is read from the game install folder (see
 * `ricochet.config.json`). Writes to `temp/`.
 *
 * @module test/roundtrip-stats
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');
const SANDBOX = join(ROOT, 'temp/rt-stats');

/**
 * @param {Buffer} buffer
 * @returns {string}
 */
function inflateText(buffer) {
  const compressed = buffer.readUInt32LE(1);
  return inflateSync(buffer.subarray(9, 9 + compressed)).toString('latin1');
}

function main() {
  const config = resolveConfig({});
  const statsPath = join(config.gameDir, 'Stats.dat');

  let original;
  try {
    original = readFileSync(statsPath);
  } catch {
    console.error(`Could not read ${statsPath}`);
    process.exit(1);
  }

  mkdirSync(SANDBOX, { recursive: true });
  const jsonPath = join(SANDBOX, 'stats.json');
  const backPath = join(SANDBOX, 'stats_rt.dat');

  try {
    execFileSync('node', [CLI, 'stats', 'decode', statsPath, '-o', jsonPath], { stdio: 'ignore' });
    execFileSync('node', [CLI, 'stats', 'encode', jsonPath, '-o', backPath], { stdio: 'ignore' });
  } catch (error) {
    console.error(`stats round-trip failed: ${error.message}`);
    process.exit(1);
  }

  const back = readFileSync(backPath);
  const before = inflateText(original);
  const after = inflateText(back);

  if (before === after) {
    console.log(`stats: content identical (${before.length} bytes)`);
    process.exit(0);
  }

  const n = Math.min(before.length, after.length);
  let i = 0;
  while (i < n && before[i] === after[i]) i += 1;
  console.log(`FAIL stats content differs at ${i} (${before.length}->${after.length})`);
  process.exit(1);
}

main();
