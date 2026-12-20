#!/usr/bin/env node
/**
 * Exercises `scripts/export-hashes.mjs` (`npm run hashes`).
 *
 * The script is the documented way to turn `dump/hash.json` into the flat
 * arrays a CI cache or a CDN manifest consumes, and nothing else in the suite
 * runs it. Every case spawns the real process in a throw-away folder, so the
 * check covers the argument parser, the two output files and every error path
 * a user can hit.
 *
 * @module test/export-hashes
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { c, glyph, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/export-hashes.mjs');

/**
 * Runs the script and captures its output.
 *
 * @param {string[]} args Arguments to pass.
 * @param {string} cwd Working directory.
 * @returns {{ status: number; stdout: string; stderr: string }} The result.
 */
function spawn(args, cwd) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const failure =
      /** @type {import('node:child_process').SpawnSyncReturns<string> & { status: number }} */ (
        error
      );

    return {
      status: failure.status ?? 1,
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? '',
    };
  }
}

/**
 * Writes a manifest and returns its path.
 *
 * @param {string} dir Folder that receives the file.
 * @param {unknown} manifest Manifest to serialise.
 * @returns {string} Absolute path of the manifest.
 */
function writeManifest(dir, manifest) {
  const file = join(dir, 'hash.json');
  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return file;
}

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
 * Reads a JSON file.
 *
 * @param {string} file Path to read.
 * @returns {any} The parsed document.
 */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export async function run() {
  const started = performance.now();
  printSection('export-hashes', 'the npm run hashes script');

  const sandbox = mkdtempSync(join(tmpdir(), 'carom-hashes-'));
  /** @type {Array<[string, () => void | Promise<void>]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  try {
    // ---------------------------------------------------------- help
    test('--help prints the usage', () => {
      const { status, stdout } = spawn(['--help'], sandbox);
      assert(status === 0, `exit ${status}`);
      assert(stdout.includes('npm run hashes'), 'no usage');
      assert(stdout.includes('--input'), 'no --input');
    });

    test('-h is the same as --help', () => {
      const { status, stdout } = spawn(['-h'], sandbox);
      assert(status === 0, `exit ${status}`);
      assert(stdout.includes('npm run hashes'), 'no usage');
    });

    // ------------------------------------------------------- happy path
    test('splits the digests into two disjoint, sorted files', () => {
      const manifest = {
        algorithm: 'sha256',
        count: 4,
        files: [
          { file: 'b.png', hash: 'bbbb', size: 1 },
          { file: 'a.scc', hash: 'cccc', size: 1 },
          { file: 'a.png', hash: 'aaaa', size: 1 },
          { file: 'b.scc', hash: 'dddd', size: 1 },
        ],
      };

      const input = writeManifest(sandbox, manifest);
      const output = join(sandbox, 'out', 'hashes.json');
      const { status, stderr } = spawn(['-i', input, '-o', output], sandbox);

      assert(status === 0, `exit ${status}: ${stderr}`);
      assert(readJson(output).join() === 'aaaa,bbbb', readFileSync(output, 'utf8'));

      const scc = readJson(join(sandbox, 'out', 'hashes.scc.json'));
      assert(scc.join() === 'cccc,dddd', scc.join());
    });

    test('the two exports are disjoint', () => {
      const output = join(sandbox, 'out', 'hashes.json');
      const all = new Set(readJson(output));
      const scc = readJson(join(sandbox, 'out', 'hashes.scc.json'));

      for (const hash of scc) assert(!all.has(hash), `${hash} is in both files`);
    });

    test('an empty manifest writes two empty arrays', () => {
      const input = writeManifest(sandbox, { files: [] });
      const output = join(sandbox, 'empty', 'hashes.json');

      assert(spawn(['-i', input, '-o', output], sandbox).status === 0, 'failed');
      assert(readJson(output).length === 0, 'not empty');
      assert(readJson(join(sandbox, 'empty', 'hashes.scc.json')).length === 0, 'not empty');
    });

    test('a missing size is accepted', () => {
      const input = writeManifest(sandbox, { files: [{ file: 'a.png', hash: 'aa' }] });
      const output = join(sandbox, 'nosize', 'hashes.json');

      assert(spawn(['-i', input, '-o', output], sandbox).status === 0, 'failed');
      assert(readJson(output)[0] === 'aa', 'wrong digest');
    });

    test('the .scc detection is case-insensitive', () => {
      const input = writeManifest(sandbox, {
        files: [
          { file: 'A.SCC', hash: '1111', size: 0 },
          { file: 'b.png', hash: '2222', size: 0 },
        ],
      });
      const output = join(sandbox, 'case', 'hashes.json');

      assert(spawn(['-i', input, '-o', output], sandbox).status === 0, 'failed');
      assert(readJson(join(sandbox, 'case', 'hashes.scc.json'))[0] === '1111', 'not an scc');
    });

    // ------------------------------------------------------ error paths
    test('a missing input fails with a hint', () => {
      const { status, stderr } = spawn(['-i', join(sandbox, 'nope.json')], sandbox);
      assert(status === 1, `exit ${status}`);
      assert(stderr.includes('Run the build first'), stderr);
    });

    test('an invalid JSON fails', () => {
      const input = join(sandbox, 'broken.json');
      writeFileSync(input, '{');
      assert(spawn(['-i', input], sandbox).status === 1, 'accepted invalid JSON');
    });

    test('a manifest without "files" fails', () => {
      const input = join(sandbox, 'nofiles.json');
      writeFileSync(input, '{}');
      const { status, stderr } = spawn(['-i', input], sandbox);
      assert(status === 1, `exit ${status}`);
      assert(stderr.includes('files'), stderr);
    });

    test('a manifest with a bad entry fails', () => {
      const input = join(sandbox, 'bad-entry.json');
      writeFileSync(input, JSON.stringify({ files: [{ file: 1 }] }));
      assert(spawn(['-i', input], sandbox).status === 1, 'accepted a bad entry');
    });

    test('a non-object manifest fails', () => {
      const input = join(sandbox, 'array.json');
      writeFileSync(input, '[]');
      assert(spawn(['-i', input], sandbox).status === 1, 'accepted an array');
    });

    test('an unknown argument fails', () => {
      const { status, stderr } = spawn(['--nope'], sandbox);
      assert(status === 1, `exit ${status}`);
      assert(stderr.includes('Unknown argument'), stderr);
    });

    test('-i without a value fails', () => {
      const { status, stderr } = spawn(['-i'], sandbox);
      assert(status === 1, `exit ${status}`);
      assert(stderr.includes('requires a path'), stderr);
    });

    test('-o without a value fails', () => {
      const { status, stderr } = spawn(['-o'], sandbox);
      assert(status === 1, `exit ${status}`);
      assert(stderr.includes('requires a path'), stderr);
    });
  } finally {
    // Registered above; the sandbox is removed once every case has run.
  }

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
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

  return { title: 'export-hashes', passed, failed, elapsed };
}

// Allow running this file directly (`node test/export-hashes.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
