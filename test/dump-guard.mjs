#!/usr/bin/env node
/**
 * Exercises every safety net of the dump pipeline.
 *
 * The guard is the only thing standing between a corrupt/foreign installation
 * and the `dump/` folder, so it is tested from every angle:
 *
 * - `verifyDump()` — content allow-list, deletion of unknown files, counters.
 * - `assertDumpComplete()` — refuses an empty dump, wipes `dump/` + `extracted/`.
 * - `writeHashManifest()` — the manifest mirrors the extracted tree.
 *
 * Everything happens inside `temp/`, so the real `extracted/` and `dump/` are
 * never touched. When a real game file is available it is copied into the
 * sandbox to exercise the happy path end-to-end.
 *
 * @module test/dump-guard
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gameFileHashes } from '../src/builders/hashes.js';
import { walkFiles } from '../src/builders/utils/fs-utils.js';
import { assertDumpComplete, verifyDump } from '../src/builders/utils/dump-guard.js';
import { writeHashManifest } from '../src/builders/utils/validate.js';
import { c, glyph, printSection, printField, printResult } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Scratch folder, unique per process so two suites can run at once. */
const SANDBOX = join(ROOT, `temp/dump-guard-${process.pid}`);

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
 * Recreates `temp/dump-guard` with the given files and returns a config that
 * points at it. The `dump/` and `extracted/` folders are created so the guard
 * can delete them.
 *
 * @param {Record<string, string | Buffer>} [files] Map of relative path to contents.
 * @returns {import('../src/builders/config.js').BuildConfig}
 */
function sandbox(files = {}) {
  rmSync(SANDBOX, { recursive: true, force: true });

  for (const [name, contents] of Object.entries(files)) {
    const target = join(SANDBOX, 'assets', name);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, contents);
  }

  mkdirSync(join(SANDBOX, 'dump'), { recursive: true });
  mkdirSync(join(SANDBOX, 'extracted'), { recursive: true });

  return /** @type {any} */ ({
    assetsDir: join(SANDBOX, 'assets'),
    outDir: join(SANDBOX, 'dump/assets'),
    dumpDir: join(SANDBOX, 'dump'),
    extractedDir: join(SANDBOX, 'extracted'),
  });
}

/**
 * @param {string} file
 * @returns {string} Lowercase hex SHA-256 digest.
 */
function digestOf(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * Builds a minimal but valid `vssver2.scc` buffer.
 *
 * @returns {Buffer}
 */
function makeScc() {
  const names = ['$/Ricochet Infinity/Game/Data/Music/Alien', 'alien.ogg'];
  const strings = Buffer.concat(
    names.map((name) => Buffer.concat([Buffer.from(name, 'latin1'), Buffer.from([0])])),
  );

  const header = Buffer.alloc(32);
  header.writeUInt16LE(0x1234, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt32LE(0x7e259eae, 4);
  Buffer.from('b32b334ab206d2ff787bcf69', 'hex').copy(header, 8);
  header.writeUInt32LE(1, 28);

  const entry = Buffer.alloc(16);
  entry.writeUInt32LE(1, 0);
  entry.writeUInt32LE(0xdeadbeef, 4);
  entry.writeUInt32LE(0xcafebabe, 8);
  entry.writeUInt32LE(2, 12);

  return Buffer.concat([header, entry, strings]);
}

/**
 * Finds a real game file whose digest is part of the allow-list.
 *
 * @returns {string | null} Absolute path, or `null` when the game is not extracted.
 */
function findRealGameFile() {
  const root = join(ROOT, 'extracted/assets');
  if (!existsSync(root)) return null;

  const allowed = new Set(gameFileHashes);

  for (const file of walkFiles(root)) {
    try {
      if (allowed.has(digestOf(file))) return file;
    } catch {
      // Ignore unreadable files.
    }
  }

  return null;
}

/** @type {string | null} */
let realGameFile = null;

/**
 * @param {string} name
 * @returns {string} Absolute path of a real game file copied into the sandbox.
 */
function copyRealGameFile(name) {
  if (realGameFile === null) throw new Error('no real game file available');
  const target = join(SANDBOX, 'assets', name);
  mkdirSync(join(target, '..'), { recursive: true });
  copyFileSync(realGameFile, target);
  return target;
}

export async function run() {
  const started = performance.now();
  printSection('dump-guard', 'every safety net of the dump pipeline');

  /** @type {string[]} */
  const failures = [];

  realGameFile = findRealGameFile();

  // ---------------------------------------------------------------------
  // verifyDump() — allow-list
  // ---------------------------------------------------------------------

  await step(
    'verifyDump: unknown file is rejected and deleted',
    async () => {
      const config = sandbox({ 'foreign.bin': 'not a game file' });
      const report = await verifyDump(config);

      check('counts the file', report.total === 1, failures);
      check('nothing accepted', report.accepted === 0, failures);
      check(
        'reports the file',
        report.ignored.some((e) => e.file === 'foreign.bin'),
        failures,
      );
      check('deletes the file', !existsSync(join(config.assetsDir, 'foreign.bin')), failures);
    },
    failures,
  );

  await step(
    'verifyDump: ignored entries carry hash, size and reason',
    async () => {
      const config = sandbox({
        'Resources/Interface/HelpMenu/Thumbs.db': 'thumbs',
        'Resources/Editor.Tutorial.txt': 'tutorial',
      });
      const report = await verifyDump(config);

      const thumbs = report.ignored.find((e) => e.file.endsWith('Thumbs.db'));
      const tutorial = report.ignored.find((e) => e.file.endsWith('Editor.Tutorial.txt'));

      check('reports both files', report.ignored.length === 2, failures);
      check('keeps the digest', /^[0-9a-f]{64}$/.test(thumbs?.hash ?? ''), failures);
      check('keeps the size', thumbs?.size === 'thumbs'.length, failures);
      check('names the thumbnail cache', thumbs?.reason === 'Windows thumbnail cache', failures);
      check(
        'falls back to a generic reason',
        tutorial?.reason === 'not part of the reference build',
        failures,
      );
      check('sorts by path', report.ignored[0].file === 'Resources/Editor.Tutorial.txt', failures);
    },
    failures,
  );

  await step(
    'verifyDump: empty file is handled',
    async () => {
      // The retail game ships 0-byte placeholders, so an empty file is only
      // accepted when its digest is part of the allow-list. Either way the
      // guard must not throw and must account for the file.
      const config = sandbox({ 'empty.bin': '' });
      const report = await verifyDump(config);

      check('counts the file', report.total === 1, failures);
      check(
        'either accepts or rejects it',
        report.accepted + report.ignored.length === 1,
        failures,
      );
    },
    failures,
  );

  await step(
    'verifyDump: nested folders are walked',
    async () => {
      const config = sandbox({
        'a/b/c/deep.bin': 'deep',
        'top.bin': 'top',
      });
      const report = await verifyDump(config);

      check('sees both files', report.total === 2, failures);
      check(
        'reports the nested path',
        report.ignored.some((e) => e.file === 'a/b/c/deep.bin'),
        failures,
      );
      check(
        'reports the top-level path',
        report.ignored.some((e) => e.file === 'top.bin'),
        failures,
      );
    },
    failures,
  );

  await step(
    'verifyDump: empty tree does not throw',
    async () => {
      const config = sandbox();
      const report = await verifyDump(config);

      check('no files', report.total === 0, failures);
      check('nothing accepted', report.accepted === 0, failures);
      check('everything missing', report.missing.length === report.expected, failures);
    },
    failures,
  );

  await step(
    'verifyDump: missing lists every unused hash',
    async () => {
      const config = sandbox({ 'foreign.bin': 'x' });
      const report = await verifyDump(config);
      const unique = new Set(gameFileHashes).size;

      check('expected matches the allow-list', report.expected === unique, failures);
      check('all hashes are missing', report.missing.length === unique, failures);
    },
    failures,
  );

  await step(
    'verifyDump: a well-formed .scc index is accepted',
    async () => {
      // The `vssver2.scc` files are generated per installation (they embed the
      // source-control root of the build machine), so they can never be in the
      // digest allow-list. They must be accepted by structure instead of being
      // deleted, otherwise the `scc` builder never sees them.
      const config = sandbox({ 'Music/Alien/vssver2.scc': makeScc() });
      const report = await verifyDump(config);

      check(
        'keeps the .scc file',
        existsSync(join(config.assetsDir, 'Music/Alien/vssver2.scc')),
        failures,
      );
      check('counts it as structural', report.structural === 1, failures);
      check('does not ignore it', report.ignored.length === 0, failures);
    },
    failures,
  );

  await step(
    'verifyDump: a corrupt .scc is still rejected',
    async () => {
      const config = sandbox({ 'Music/Alien/vssver2.scc': 'not an scc file' });
      const report = await verifyDump(config);

      check(
        'deletes the corrupt file',
        !existsSync(join(config.assetsDir, 'Music/Alien/vssver2.scc')),
        failures,
      );
      check('reports it', report.ignored.length === 1, failures);
    },
    failures,
  );

  await step(
    'verifyDump: a real game file is accepted',
    async () => {
      if (realGameFile === null) return;

      const config = sandbox();
      copyRealGameFile('Resources/Real.GameFile');
      const report = await verifyDump(config);

      check('accepts the file', report.accepted === 1, failures);
      check(
        'keeps the file',
        existsSync(join(config.assetsDir, 'Resources/Real.GameFile')),
        failures,
      );
      check('nothing ignored', report.ignored.length === 0, failures);
    },
    failures,
  );

  await step(
    'verifyDump: a corrupted real file is rejected',
    async () => {
      if (realGameFile === null) return;

      const config = sandbox();
      const target = copyRealGameFile('Resources/Corrupted.GameFile');
      // Flip a single byte so the digest no longer matches.
      const bytes = readFileSync(target);
      bytes[0] = bytes[0] ^ 0xff;
      writeFileSync(target, bytes);

      const report = await verifyDump(config);

      check(
        'rejects the corrupted file',
        report.ignored.some((e) => e.file === 'Resources/Corrupted.GameFile'),
        failures,
      );
      check('deletes the corrupted file', !existsSync(target), failures);
    },
    failures,
  );

  await step(
    'verifyDump: mixed tree keeps only the known file',
    async () => {
      if (realGameFile === null) return;

      const config = sandbox({ 'foreign.bin': 'nope' });
      copyRealGameFile('Resources/Real.GameFile');

      const report = await verifyDump(config);

      check('accepts one', report.accepted === 1, failures);
      check('ignores one', report.ignored.length === 1, failures);
      check(
        'keeps the real file',
        existsSync(join(config.assetsDir, 'Resources/Real.GameFile')),
        failures,
      );
      check(
        'removes the foreign file',
        !existsSync(join(config.assetsDir, 'foreign.bin')),
        failures,
      );
    },
    failures,
  );

  // ---------------------------------------------------------------------
  // assertDumpComplete() — hard failure
  // ---------------------------------------------------------------------

  await step(
    'assertDumpComplete: rejects a dump with no match',
    async () => {
      const config = sandbox({ 'foreign.bin': 'nope' });
      const report = await verifyDump(config);

      let error = null;
      try {
        await assertDumpComplete(config, report);
      } catch (caught) {
        error = caught;
      }

      check('throws', error !== null, failures);
      check('mentions corruption', String(error?.message).includes('corrupted'), failures);
    },
    failures,
  );

  await step(
    'assertDumpComplete: wipes dump/ and extracted/',
    async () => {
      const config = sandbox({ 'foreign.bin': 'nope' });
      const report = await verifyDump(config);

      await assertDumpComplete(config, report).catch(() => {});

      check('dump/ deleted', !existsSync(config.dumpDir), failures);
      check('extracted/ deleted', !existsSync(config.extractedDir), failures);
    },
    failures,
  );

  await step(
    'assertDumpComplete: accepts a partial dump',
    async () => {
      const config = sandbox();
      const report = {
        total: 1,
        accepted: 1,
        expected: new Set(gameFileHashes).size,
        ignored: [],
        missing: [...new Set(gameFileHashes)].slice(1),
      };

      let threw = false;
      try {
        await assertDumpComplete(config, report);
      } catch {
        threw = true;
      }

      check('does not throw', !threw, failures);
      check('keeps dump/', existsSync(config.dumpDir), failures);
      check('keeps extracted/', existsSync(config.extractedDir), failures);
    },
    failures,
  );

  await step(
    'assertDumpComplete: accepts a complete dump',
    async () => {
      const config = sandbox();
      const unique = new Set(gameFileHashes).size;
      const report = {
        total: unique,
        accepted: unique,
        expected: unique,
        ignored: [],
        missing: [],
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

  // ---------------------------------------------------------------------
  // writeHashManifest() — the manifest mirrors the extracted tree
  // ---------------------------------------------------------------------

  await step(
    'writeHashManifest: hashes every extracted file',
    async () => {
      const config = sandbox({
        'a.txt': 'alpha',
        'nested/b.txt': 'beta',
      });

      const manifest = await writeHashManifest(config);

      check('counts both files', manifest.count === 2, failures);
      check('writes hash.json', existsSync(join(config.dumpDir, 'hash.json')), failures);
      check(
        'records the relative path',
        manifest.files.some((entry) => entry.file === 'nested/b.txt'),
        failures,
      );
      check(
        'records the size',
        manifest.files.every((entry) => entry.size > 0),
        failures,
      );
    },
    failures,
  );

  await step(
    'writeHashManifest: pretty-prints by default',
    async () => {
      const config = sandbox({ 'a.txt': 'alpha' });

      await writeHashManifest(config);

      const raw = readFileSync(join(config.dumpDir, 'hash.json'), 'utf8');
      check('indents the JSON', raw.includes('\n  "algorithm"'), failures);
    },
    failures,
  );

  await step(
    'writeHashManifest: minifies when asked',
    async () => {
      const config = sandbox({ 'a.txt': 'alpha' });

      await writeHashManifest(config, undefined, { minify: true });

      const raw = readFileSync(join(config.dumpDir, 'hash.json'), 'utf8');
      check('writes a single line', raw.trim().split('\n').length === 1, failures);
      check('keeps the payload', JSON.parse(raw).count === 1, failures);
    },
    failures,
  );

  await step(
    'writeHashManifest: never hashes dump/data',
    async () => {
      const config = sandbox({ 'a.txt': 'alpha' });
      mkdirSync(join(config.dumpDir, 'data'), { recursive: true });
      writeFileSync(join(config.dumpDir, 'data', 'generated.json'), '{}');

      const manifest = await writeHashManifest(config);

      check('ignores dump/data', manifest.count === 1, failures);
      check(
        'only lists extracted files',
        manifest.files.every((entry) => !entry.file.startsWith('data/')),
        failures,
      );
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
  printField('reference', `${new Set(gameFileHashes).size} unique hash(es)`);
  printField('fixture', realGameFile === null ? 'none (game not extracted)' : 'real game file');
  printResult({ passed, failed, elapsed });

  return { title: 'dump-guard', passed, failed, elapsed };
}

// Allow running this file directly (`node test/dump-guard.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
