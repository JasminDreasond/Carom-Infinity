#!/usr/bin/env node
/**
 * Runs every round-trip check and prints a summary.
 *
 * Each check is a standalone script that exits non-zero on failure, so this
 * runner simply spawns them in order and aggregates the result.
 *
 * @module test/run-all
 */
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));

const CHECKS = ['roundtrip-ricochet.mjs', 'roundtrip-stats.mjs'];

let failed = 0;

for (const check of CHECKS) {
  console.log(`\n=== ${check} ===`);
  const result = spawnSync('node', [join(HERE, check)], { stdio: 'inherit' });
  if (result.status !== 0) failed += 1;
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}

console.log('\nAll checks passed');
