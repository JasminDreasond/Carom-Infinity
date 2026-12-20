#!/usr/bin/env node
/**
 * Exercises the shared hash layer (`src/builders/utils/hash.js`).
 *
 * The rest of the suite compares real game files; this check makes sure the
 * comparison primitives themselves behave (and that they only rely on the Web
 * Crypto API) without needing an installation.
 *
 * @module test/hash
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_HASH_ALGORITHM,
  buffersMatch,
  compareBuffers,
  compareFiles,
  compareText,
  filesMatch,
  hashBuffer,
  hashFile,
  hashText,
  shortHash,
  textsMatch,
} from '../src/builders/utils/hash.js';
import { c, glyph, printSection, printField, printResult } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Scratch folder, unique per process so two suites can run at once. */
const SANDBOX = join(ROOT, `temp/hash-${process.pid}`);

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

export async function run() {
  const started = performance.now();
  printSection('hash', 'shared comparison layer (Web Crypto)');

  /** @type {string[]} */
  const failures = [];

  await step(
    'hashText',
    async () => {
      // Known SHA-256 vectors.
      check(
        'hashText empty',
        (await hashText('')) === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        failures,
      );
      check(
        'hashText abc',
        (await hashText('abc')) ===
          'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        failures,
      );
      check(
        'hashText is stable',
        (await hashText('carom')) === (await hashText('carom')),
        failures,
      );
    },
    failures,
  );

  await step(
    'compareText',
    async () => {
      const same = await compareText('a', 'a');
      const diff = await compareText('a', 'b');
      check('compareText equal', same.equal, failures);
      check('compareText different', !diff.equal, failures);
      check('compareText algorithm', same.algorithm === DEFAULT_HASH_ALGORITHM, failures);
      check('compareText digests', same.source === same.target, failures);
      check('textsMatch', await textsMatch('x', 'x'), failures);
    },
    failures,
  );

  await step(
    'buffers',
    async () => {
      const a = Buffer.from('hello');
      const b = Buffer.from('hello');
      const c2 = Buffer.from('world');
      check('buffers equal', (await compareBuffers(a, b)).equal, failures);
      check('buffers different', !(await compareBuffers(a, c2)).equal, failures);
      check('buffersMatch', await buffersMatch(a, b), failures);
      check(
        'hashBuffer matches hashText',
        (await hashBuffer(a)) === (await hashText('hello')),
        failures,
      );
    },
    failures,
  );

  rmSync(SANDBOX, { recursive: true, force: true });
  mkdirSync(SANDBOX, { recursive: true });

  const left = join(SANDBOX, 'left.bin');
  const right = join(SANDBOX, 'right.bin');
  const other = join(SANDBOX, 'other.bin');
  writeFileSync(left, 'the same bytes');
  writeFileSync(right, 'the same bytes');
  writeFileSync(other, 'different bytes');

  await step(
    'files',
    async () => {
      check(
        'hashFile matches hashText',
        (await hashFile(left)) === (await hashText('the same bytes')),
        failures,
      );
      check('filesMatch equal', await filesMatch(left, right), failures);
      check('filesMatch different', !(await filesMatch(left, other)), failures);
      check(
        'compareFiles reports algorithm',
        (await compareFiles(left, right)).algorithm === DEFAULT_HASH_ALGORITHM,
        failures,
      );
    },
    failures,
  );

  await step(
    'shortHash',
    async () => {
      check('shortHash length', shortHash('abcdef0123456789', 8).length === 8, failures);
      check(
        'shortHash prefix',
        'abcdef0123456789'.startsWith(shortHash('abcdef0123456789', 8)),
        failures,
      );
    },
    failures,
  );

  await step(
    'validation',
    async () => {
      let threw = false;
      try {
        // @ts-expect-error -- deliberately wrong type.
        await hashText(42);
      } catch {
        threw = true;
      }
      check('hashText rejects non-strings', threw, failures);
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
  printField('algorithm', DEFAULT_HASH_ALGORITHM);
  printResult({ passed, failed, elapsed });

  return { title: 'hash', passed, failed, elapsed };
}

// Allow running this file directly (`node test/hash.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
