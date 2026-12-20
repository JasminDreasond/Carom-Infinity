#!/usr/bin/env node
/**
 * Runs the real build and compares the result with the reference `dump/`.
 *
 * Every other check reads the `dump/` folder that is already on disk, which
 * proves the output is *consistent*, not that the build can produce it. This
 * check closes that gap: it runs `src/builders/index.js` for a subset of the
 * pipeline into a throw-away folder and compares the JSON with the reference
 * `dump/data/` and `dump/hash.json`.
 *
 * The check needs an installation (it reads `extracted/assets`), so it is
 * skipped when the tree was never built. Run it with `--require-dump` in CI to
 * turn the skip into a failure.
 *
 * @module test/build-fresh
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';
import { requireDump } from './lib/env.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');
const REFERENCE = join(ROOT, 'dump');
const ASSETS = join(ROOT, 'extracted/assets');

/** Builders to run. They are cheap and cover a document and a binary format. */
const BUILDERS = ['misc', 'brick-styles'];

/**
 * Asserts a condition.
 *
 * @param {unknown condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Lists every JSON file below `dir`, relative and sorted.
 *
 * @param {string} dir Directory to walk.
 * @param {string} [prefix] Prefix used by the recursion.
 * @returns {string[]} Relative POSIX paths.
 */
function jsonFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];

  /** @type {string[]} */
  const files = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    const full = join(dir, entry.name);

    if (entry.isDirectory()) files.push(...jsonFiles(full, relativePath));
    else if (entry.name.endsWith('.json')) files.push(relativePath);
  }

  return files.sort();
}

/**
 * Runs the CLI.
 *
 * @param {string[]} args Arguments to pass.
 * @param {NodeJS.ProcessEnv} [env] Extra environment variables.
 * @returns {string} The combined output.
 */
function build(args, env = {}) {
  return execFileSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
}

/**
 * Runs the build once into `target` and returns the output folder.
 *
 * @param {string} target Directory that receives `dump/`.
 * @param {string[]} only Builders to run.
 * @returns {string} The dump folder.
 */
function runBuild(target, only) {
  const dump = join(target, 'dump');

  build([
    '--only',
    only.join(','),
    '--assets',
    ASSETS,
    '--dump',
    dump,
    '--extracted',
    join(target, 'extracted'),
    '--mode',
    'development',
    '--skip-movies',
    '--no-clean',
    '--no-color',
  ]);

  return dump;
}

export async function run() {
  const started = performance.now();
  printSection('build-fresh', 'the build reproduces the reference dump');

  if (!existsSync(join(REFERENCE, 'hash.json')) || !existsSync(ASSETS)) {
    requireDump('build-fresh');

    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'build-fresh', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  const sandbox = tempDir('carom-build-fresh-');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  /** @type {string} */
  let fresh = '';

  try {
    fresh = runBuild(sandbox, BUILDERS);
  } catch (error) {
    const failure = /** @type {any} */ (error);
    console.log(`  ${c.red(glyph.fail)} ${c.red('build failed')}`);
    console.log(String(failure.stdout ?? ''));
    console.log(String(failure.stderr ?? ''));

    rmSync(sandbox, { recursive: true, force: true });
    return { title: 'build-fresh', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  test('every builder wrote the same files', () => {
    for (const builder of BUILDERS) {
      const folder = builder === 'brick-styles' ? 'brick_styles' : builder;
      const expected = jsonFiles(join(REFERENCE, 'data', folder));
      const actual = jsonFiles(join(fresh, 'data', folder));

      assert(
        expected.join('\n') === actual.join('\n'),
        `${folder}: ${actual.length} file(s), expected ${expected.length}`,
      );
    }
  });

  test('every document is byte-identical to the reference', () => {
    for (const builder of BUILDERS) {
      const folder = builder === 'brick-styles' ? 'brick_styles' : builder;

      for (const file of jsonFiles(join(REFERENCE, 'data', folder))) {
        const expected = readFileSync(join(REFERENCE, 'data', folder, file), 'utf8');
        const actual = readFileSync(join(fresh, 'data', folder, file), 'utf8');

        assert(actual === expected, `${folder}/${file} differs from the reference`);
      }
    }
  });

  test('the hash manifest matches the reference', () => {
    const expected = JSON.parse(readFileSync(join(REFERENCE, 'hash.json'), 'utf8'));
    const actual = JSON.parse(readFileSync(join(fresh, 'hash.json'), 'utf8'));

    assert(
      actual.files.length === expected.files.length,
      `${actual.files.length} file(s), expected ${expected.files.length}`,
    );

    const byFile = new Map(expected.files.map((entry) => [entry.file, entry.hash]));

    for (const entry of actual.files) {
      assert(byFile.get(entry.file) === entry.hash, `${entry.file} has a different digest`);
    }
  });

  test('a second build is deterministic', () => {
    const second = join(sandbox, 'second');

    try {
      const other = runBuild(second, BUILDERS);

      for (const builder of BUILDERS) {
        const folder = builder === 'brick-styles' ? 'brick_styles' : builder;

        for (const file of jsonFiles(join(fresh, 'data', folder))) {
          const left = readFileSync(join(fresh, 'data', folder, file), 'utf8');
          const right = readFileSync(join(other, 'data', folder, file), 'utf8');

          assert(left === right, `${folder}/${file} is not deterministic`);
        }
      }
    } finally {
      rmSync(second, { recursive: true, force: true });
    }
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  rmSync(sandbox, { recursive: true, force: true });

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'build-fresh', passed, failed, elapsed };
}

// Allow running this file directly (`node test/build-fresh.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
