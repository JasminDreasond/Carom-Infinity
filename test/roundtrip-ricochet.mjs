#!/usr/bin/env node
/**
 * Round-trips every level file through the `ricochet` CLI and asserts the
 * decoded content survives.
 *
 *   ricochet decode <file> -o <sandbox>/out.json
 *   ricochet encode <sandbox>/out.json -o <sandbox>/back.bin --no-compress
 *
 * The check runs against a throw-away sandbox (`temp/sandbox/`) that is rebuilt
 * from the configured game folder on every run:
 *
 * 1. `Rounds/` and `Stats.dat` are copied from the installation.
 * 2. Every `.red` archive is unpacked next to them, so community content is
 *    exercised too.
 * 3. Every level file found in either place is round-tripped.
 * 4. The sandbox is deleted, whatever the outcome.
 *
 * Level files ship in two shapes: the official campaign files are plain text,
 * while the community packs are compressed containers. The contract is that the
 * **decoded text** is preserved, so the comparison is done on the decoded
 * content instead of the raw bytes.
 *
 * @module test/roundtrip-ricochet
 */
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodeRicochet } from '../src/builders/utils/ricochet.js';
import {
  parseReflexiveObjectText,
  stringifyReflexiveObjectText,
} from '../src/builders/utils/reflexive.js';
import { hashText, shortHash, textsMatch } from '../src/builders/utils/hash.js';
import { createSandbox, disposeSandbox } from './lib/sandbox.mjs';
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

const LEVEL_EXTENSIONS = ['.ricocheti', '.ricochet', '.ricochetlw'];

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const out = [];

  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }

  return out;
}

/**
 * @param {string} file
 * @returns {boolean}
 */
function isLevelFile(file) {
  const lower = file.toLowerCase();
  return LEVEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * @param {string} dir
 * @returns {string[]} Every level file below `dir`, sorted.
 */
function findLevelFiles(dir) {
  return walk(dir).filter(isLevelFile).sort();
}

/**
 * Round-trips `files` through the `ricochet` CLI and compares the decoded text.
 *
 * @param {string[]} files Absolute paths to the level files.
 * @param {string} sandboxRoot Scratch folder for the intermediate files.
 * @returns {Promise<{ passed: number; failed: number; bytes: number; failures: string[] }>}
 */
async function roundTripLevels(files, sandboxRoot) {
  const jsonPath = join(sandboxRoot, 'out.json');
  const backPath = join(sandboxRoot, 'back.bin');

  const progress = createProgress(files.length);

  let passed = 0;
  let failed = 0;
  let bytes = 0;
  /** @type {string[]} */
  const failures = [];

  for (const [index, file] of files.entries()) {
    progress.tick(index + 1, relative(sandboxRoot, file));

    const original = readFileSync(file);
    bytes += original.length;

    try {
      execFileSync('node', [CLI, 'ricochet', 'decode', file, '-o', jsonPath], { stdio: 'ignore' });
      execFileSync('node', [CLI, 'ricochet', 'encode', jsonPath, '-o', backPath, '--no-compress'], {
        stdio: 'ignore',
      });

      // The CLI always writes plain text, so decoding both sides normalises the
      // compressed community packs and the plain-text campaign files.
      const before = decodeRicochet(original, file).text;
      const after = readFileSync(backPath).toString('latin1');

      if (await textsMatch(before, after)) {
        passed += 1;
      } else {
        failed += 1;
        const n = Math.min(before.length, after.length);
        let i = 0;
        while (i < n && before[i] === after[i]) i += 1;
        const left = shortHash(await hashText(before));
        const right = shortHash(await hashText(after));
        failures.push(
          `Rounds/${relative(sandboxRoot, file)} @${i} ` +
            `(${before.length}->${after.length}, ${left} != ${right})`,
        );
      }
    } catch (error) {
      failed += 1;
      failures.push(`Rounds/${relative(sandboxRoot, file)}: ${error.message}`);
    }
  }

  progress.clear();

  return { passed, failed, bytes, failures };
}

/**
 * Round-trips every Reflexive document unpacked from a `.red` archive.
 *
 * Community archives are the wild west: they mix single- and multi-document
 * files, so the contract is not byte equality but **stability**. A file passes
 * when it decodes to text and re-encoding that text yields a document that
 * decodes to the exact same tree again (the fixed point the builders rely on).
 *
 * @param {string} modsDir
 * @returns {Promise<{ passed: number; failed: number; bytes: number; failures: string[] }>}
 */
async function roundTripMods(modsDir) {
  const files = walk(modsDir);
  const progress = createProgress(files.length);

  let passed = 0;
  let failed = 0;
  let bytes = 0;
  /** @type {string[]} */
  const failures = [];

  for (const [index, file] of files.entries()) {
    progress.tick(index + 1, relative(modsDir, file));

    const raw = readFileSync(file);
    bytes += raw.length;

    try {
      const original = decodeRicochet(raw, file).text;
      const once = stringifyReflexiveObjectText(parseReflexiveObjectText(original));
      const twice = stringifyReflexiveObjectText(parseReflexiveObjectText(once));

      // The first pass may normalise the document (e.g. wrap several roots in a
      // `CObject`), but from then on the text must be a fixed point.
      if (await textsMatch(once, twice)) {
        passed += 1;
      } else {
        failed += 1;
        const left = shortHash(await hashText(once));
        const right = shortHash(await hashText(twice));
        failures.push(`mods/${relative(modsDir, file)} (unstable: ${left} != ${right})`);
      }
    } catch (error) {
      failed += 1;
      failures.push(`mods/${relative(modsDir, file)}: ${error.message}`);
    }
  }

  progress.clear();

  return { passed, failed, bytes, failures };
}

export async function run() {
  const started = performance.now();
  printSection('ricochet', 'decode → encode round-trip of every level file');

  /** @type {import('./lib/sandbox.mjs').Sandbox} */
  let sandbox;

  try {
    sandbox = await createSandbox();
  } catch (error) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(error.message)}`);
    return { title: 'ricochet', passed: 0, failed: 1, elapsed: 0 };
  }

  try {
    const levels = findLevelFiles(sandbox.roundsDir);

    if (levels.length === 0) {
      console.log(`  ${c.red(glyph.fail)} ${c.red('No level files found in the sandbox')}`);
      return { title: 'ricochet', passed: 0, failed: 1, elapsed: 0 };
    }

    const levelResult = await roundTripLevels(levels, sandbox.root);
    const modResult = await roundTripMods(sandbox.modsDir);

    const failures = [...levelResult.failures, ...modResult.failures];
    for (const failure of failures) {
      console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
    }

    const elapsed = performance.now() - started;
    printField('levels', `${levels.length} file(s)`);
    printField('mods', `${sandbox.mods} archive(s)`);
    printField('size', formatBytes(levelResult.bytes + modResult.bytes));
    printResult({
      passed: levelResult.passed + modResult.passed,
      failed: levelResult.failed + modResult.failed,
      elapsed,
    });

    return {
      title: 'ricochet',
      passed: levelResult.passed + modResult.passed,
      failed: levelResult.failed + modResult.failed,
      elapsed,
    };
  } finally {
    await disposeSandbox();
  }
}

// Allow running this file directly (`node test/roundtrip-ricochet.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
