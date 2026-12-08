#!/usr/bin/env node
/**
 * Round-trips the player profile through the `stats` CLI and asserts the
 * decompressed content is identical.
 *
 *   stats decode <Stats.dat> -o <sandbox>/stats.json
 *   stats encode <sandbox>/stats.json -o <sandbox>/stats_rt.dat
 *
 * The zlib stream is NOT compared: the retail file was produced by a 2007-era
 * zlib and no modern deflate level reproduces it byte-for-byte. The contract is
 * that the *content* survives the round-trip.
 *
 * The profile is read from the sandbox (`temp/sandbox/game/Stats.dat`), which is
 * populated from the configured installation and deleted when the check ends.
 *
 * @module test/roundtrip-stats
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hashText, shortHash, textsMatch } from '../src/builders/utils/hash.js';
import { createSandbox, disposeSandbox } from './lib/sandbox.mjs';
import { c, glyph, formatBytes, printSection, printField, printResult } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/**
 * @param {Buffer} buffer
 * @returns {string}
 */
function inflateText(buffer) {
  const compressed = buffer.readUInt32LE(1);
  return inflateSync(buffer.subarray(9, 9 + compressed)).toString('latin1');
}

export async function run() {
  const started = performance.now();
  printSection('stats', 'decode → encode round-trip of the player profile');

  /** @type {import('./lib/sandbox.mjs').Sandbox} */
  let sandbox;

  try {
    sandbox = await createSandbox({ mods: false });
  } catch (error) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(error.message)}`);
    return { title: 'stats', passed: 0, failed: 1, elapsed: 0 };
  }

  try {
    const statsPath = sandbox.statsFile;

    let original;
    try {
      original = readFileSync(statsPath);
    } catch {
      console.log(`  ${c.red(glyph.fail)} ${c.red(`Could not read ${statsPath}`)}`);
      return { title: 'stats', passed: 0, failed: 1, elapsed: 0 };
    }

    mkdirSync(sandbox.root, { recursive: true });
    const jsonPath = join(sandbox.root, 'stats.json');
    const backPath = join(sandbox.root, 'stats_rt.dat');

    let passed = 0;
    let failed = 0;

    try {
      execFileSync('node', [CLI, 'stats', 'decode', statsPath, '-o', jsonPath], {
        stdio: 'ignore',
      });
      execFileSync('node', [CLI, 'stats', 'encode', jsonPath, '-o', backPath], { stdio: 'ignore' });
    } catch (error) {
      console.log(`  ${c.red(glyph.fail)} ${c.red(`stats round-trip failed: ${error.message}`)}`);
      return { title: 'stats', passed: 0, failed: 1, elapsed: performance.now() - started };
    }

    const back = readFileSync(backPath);
    const before = inflateText(original);
    const after = inflateText(back);

    // The zlib stream is not reproducible, so the contract is that the inflated
    // text hashes to the same SHA-256 digest after the round-trip.
    if (await textsMatch(before, after)) {
      passed = 1;
    } else {
      failed = 1;
      const n = Math.min(before.length, after.length);
      let i = 0;
      while (i < n && before[i] === after[i]) i += 1;
      const left = shortHash(await hashText(before));
      const right = shortHash(await hashText(after));
      console.log(
        `  ${c.red(glyph.fail)} content differs at ${i} (${before.length}->${after.length}, ${left} != ${right})`,
      );
    }

    const elapsed = performance.now() - started;
    printField('profile', `${formatBytes(original.length)} (${before.length} bytes of text)`);
    printResult({ passed, failed, elapsed });

    return { title: 'stats', passed, failed, elapsed };
  } finally {
    await disposeSandbox();
  }
}

// Allow running this file directly (`node test/roundtrip-stats.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
