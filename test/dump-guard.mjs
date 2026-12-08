#!/usr/bin/env node
/**
 * Exercises the dump guard (`src/builders/utils/dump-guard.js`).
 *
 * The guard decides which extracted files belong to a valid Ricochet Infinity
 * installation. These checks build a throw-away tree in `temp/` so they never
 * touch the real `extracted/` or `dump/` folders.
 *
 * @module test/dump-guard
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gameFileHashes } from '../src/builders/hashes.js';
import { assertDumpComplete, verifyDump } from '../src/builders/utils/dump-guard.js';
import { c, glyph, printSection, printField, printResult } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SANDBOX = join(ROOT, 'temp/dump-guard');

/**
 * @param {string} name
 * @param {boolean} condition
 * @param {string[]} failures
 * @returns {void}
 */
function check(name, condition, failures) {
  if (!condition) failures.push(name);
}

/**
 * @param {string} name
 * @param {() => Promise<void>} body
 * @param {string[]} failures
 * @returns {Promise<void>}
 */
async function step(name, body, failures) {
  try {
    await body();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * @param {string} root
 * @param {Record<string, string>} files
 * @returns {import('../src/builders/config.js').BuildConfig}
 */
function sandbox(root, files) {
  rmSync(root, { recursive: true, force: true });

  for (const [name, contents] of Object.entries(files)) {
    const target = join(root, 'assets', name);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, contents);
  }

  mkdirSync(join(root, 'dump'), { recursive: true });

  return /** @type {any} */ ({
    assetsDir: join(root, 'assets'),
    outDir: join(root, 'dump/assets'),
    dumpDir: join(root, 'dump'),
    extractedDir: join(root, 'extracted'),
  });
}

export async function run() {
  const started = performance.now();
  printSection('dump-guard', 'allow-list of extracted game files');

  /** @type {string[]} */
  const failures = [];

  await step(
    'known files are kept',
    async () => {
      // The hash list ships with the real game; an empty tree has no matches.
      const config = sandbox(SANDBOX, { 'keep.txt': 'x' });
      const report = await verifyDump(config);

      check('counts the file', report.total === 1, failures);
      check('rejects the unknown file', report.ignored.length === 1, failures);
      check('nothing accepted', report.accepted === 0, failures);
    },
    failures,
  );

  await step(
    'unknown files are deleted from the source',
    async () => {
      const config = sandbox(SANDBOX, { 'foreign.bin': 'not a game file' });
      await verifyDump(config);

      const { existsSync } = await import('node:fs');
      check('file removed', !existsSync(join(config.assetsDir, 'foreign.bin')), failures);
    },
    failures,
  );

  await step(
    'assertDumpComplete rejects an empty dump',
    async () => {
      const config = sandbox(SANDBOX, { 'foreign.bin': 'nope' });
      const report = await verifyDump(config);

      let threw = false;
      try {
        await assertDumpComplete(config, report);
      } catch {
        threw = true;
      }

      check('throws when nothing matched', threw, failures);
    },
    failures,
  );

  await step(
    'assertDumpComplete accepts a partial dump',
    async () => {
      const config = sandbox(SANDBOX, {});

      // Simulate a distribution that only ships a subset of the reference
      // hashes: at least one match is enough.
      const report = {
        total: 1,
        accepted: 1,
        expected: gameFileHashes.length,
        ignored: [],
        missing: gameFileHashes.slice(1),
      };

      let threw = false;
      try {
        await assertDumpComplete(config, report);
      } catch {
        threw = true;
      }

      check('does not throw', !threw, failures);
    },
    failures,
  );

  rmSync(SANDBOX, { recursive: true, force: true });

  const passed = failures.length === 0 ? 1 : 0;
  const failed = failures.length === 0 ? 0 : 1;

  for (const failure of failures) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
  }

  const elapsed = performance.now() - started;
  printField('reference', `${gameFileHashes.length} known hash(es)`);
  printResult({ passed, failed, elapsed });

  return { title: 'dump-guard', passed, failed, elapsed };
}

// Allow running this file directly (`node test/dump-guard.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
