#!/usr/bin/env node
/**
 * Exercises the `mods` command.
 *
 * `test/roundtrip-mods.mjs` proves that `extract --editable` and `pack` are
 * inverse operations on the real archives, and `test/build.mjs` covers the
 * suffix mapping of `mods check`. This file is the command layer: the argument
 * handling, the table `mods list` prints, the `--force` guard and the exit
 * paths of `mods check`.
 *
 * Every archive is built in memory, so the check needs no game installation.
 *
 * @module test/mods-command
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMods } from '../src/builders/mods/commands/mods.js';
import { createZip } from '../src/builders/zip/zip-writer.js';
import { captureConsole } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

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
 * Asserts that a promise rejects with a message containing `needle`.
 *
 * @param {() => Promise<unknown>} body Call to run.
 * @param {string} needle Expected substring.
 * @returns {Promise<void>}
 */
async function rejects(body, needle) {
  try {
    await body();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (!message.includes(needle)) {
      throw new Error(`expected ${JSON.stringify(needle)}, got ${JSON.stringify(message)}`);
    }

    return;
  }

  throw new Error(`expected a rejection containing ${JSON.stringify(needle)}`);
}

/**
 * Builds a `.red` archive.
 *
 * @param {string} file Destination path.
 * @param {Array<{ name: string; data: string }>} files Entries to write.
 * @returns {void}
 */
function writeMod(file, files) {
  writeFileSync(
    file,
    createZip(
      files.map((entry) => ({ name: entry.name, data: Buffer.from(entry.data, 'latin1') })),
      { mtime: new Date('2020-01-01T00:00:00Z') },
    ),
  );
}

/**
 * Builds the options object `runMods()` expects.
 *
 * @param {Record<string, unknown>} overrides Fields to override.
 * @returns {any} The options.
 */
function cli(overrides = {}) {
  return {
    command: 'mods',
    action: 'list',
    positionals: [],
    root: ROOT,
    out: undefined,
    compression: undefined,
    editable: false,
    force: false,
    json: false,
    ...overrides,
  };
}

export async function run() {
  const started = performance.now();
  printSection('mods-command', 'the mods sub-commands');

  const sandbox = mkdtempSync(join(tmpdir(), 'carom-mods-cmd-'));
  const archive = join(sandbox, 'Test Mod.red');

  writeMod(archive, [
    { name: 'readme.txt', data: 'hello' },
    { name: 'Resources/Notes.txt', data: 'notes' },
  ]);

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  try {
    // ------------------------------------------------------------ list
    test('list prints one row per archive', async () => {
      const { text } = await captureConsole(() =>
        runMods(cli({ action: 'list', positionals: [sandbox] })),
      );

      assert(text.includes('Test Mod.red'), text);
      assert(text.includes('1 mod(s)'), text);
      assert(text.includes('2 files'), text);
    });

    test('list --json prints the rows', async () => {
      const { text } = await captureConsole(() =>
        runMods(cli({ action: 'list', positionals: [sandbox], json: true })),
      );

      const rows = JSON.parse(text.slice(text.indexOf('[')));
      assert(rows.length === 1, `got ${rows.length} row(s)`);
      assert(rows[0].name === 'Test Mod', rows[0].name);
      assert(rows[0].entries === 2, String(rows[0].entries));
      assert(rows[0].error === undefined, 'unexpected error');
    });

    test('list reports an empty folder', async () => {
      const empty = mkdtempSync(join(tmpdir(), 'carom-mods-empty-'));

      try {
        const { text } = await captureConsole(() =>
          runMods(cli({ action: 'list', positionals: [empty] })),
        );

        assert(text.includes('No .red files found'), text);
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });

    test('list reports an unreadable archive', async () => {
      const broken = join(sandbox, 'broken.red');
      writeFileSync(broken, 'not a zip');

      try {
        const { text } = await captureConsole(() =>
          runMods(cli({ action: 'list', positionals: [sandbox], json: true })),
        );
        const rows = JSON.parse(text.slice(text.indexOf('[')));
        const failure = rows.find((row) => row.file === 'broken.red');

        assert(failure !== undefined, 'missing row');
        assert(failure.error !== undefined, 'no error reported');
      } finally {
        rmSync(broken, { force: true });
      }
    });

    // --------------------------------------------------------- extract
    test('extract writes the files', async () => {
      const out = join(sandbox, 'out');

      await captureConsole(() =>
        runMods(cli({ action: 'extract', positionals: [archive], out, force: true })),
      );

      assert(readFileSync(join(out, 'readme.txt'), 'utf8') === 'hello', 'wrong contents');
      assert(existsSync(join(out, 'Resources/Notes.txt')), 'missing nested file');
    });

    test('extract refuses to overwrite without --force', async () => {
      const out = join(sandbox, 'out');

      await rejects(
        () => runMods(cli({ action: 'extract', positionals: [archive], out })),
        'Refusing to overwrite',
      );
    });

    test('extract requires a path', async () => {
      await rejects(() => runMods(cli({ action: 'extract' })), 'requires the path');
    });

    // ------------------------------------------------------------ pack
    test('pack rebuilds the archive', async () => {
      const source = join(sandbox, 'out');
      const target = join(sandbox, 'repacked.red');

      await captureConsole(() =>
        runMods(
          cli({
            action: 'pack',
            positionals: [source],
            out: target,
            force: true,
          }),
        ),
      );

      assert(existsSync(target), 'no archive');

      const list = await captureConsole(() =>
        runMods(cli({ action: 'list', positionals: [sandbox], json: true })),
      );
      const rows = JSON.parse(list.text.slice(list.text.indexOf('[')));
      const row = rows.find((item) => item.file === 'repacked.red');

      assert(row !== undefined && row.entries === 2, JSON.stringify(row));
    });

    test('pack rejects an unknown compression', async () => {
      await rejects(
        () =>
          runMods(
            cli({
              action: 'pack',
              positionals: [join(sandbox, 'out')],
              compression: 'brotli',
              force: true,
            }),
          ),
        'Unknown --compression value',
      );
    });

    test('pack requires a path', async () => {
      await rejects(() => runMods(cli({ action: 'pack' })), 'requires the path');
    });

    // ----------------------------------------------------------- check
    test('check accepts an archive with no document', async () => {
      const { text } = await captureConsole(() =>
        runMods(cli({ action: 'check', positionals: [archive] })),
      );

      assert(text.includes('1 mod(s)'), text);
      assert(text.includes('0 document(s)'), text);
    });

    test('check requires a path', async () => {
      await rejects(() => runMods(cli({ action: 'check' })), 'requires at least one');
    });

    test('check fails on an unreadable archive', async () => {
      const broken = join(sandbox, 'broken-check.red');
      writeFileSync(broken, 'not a zip');

      try {
        const { text } = await captureConsole(() =>
          rejects(() => runMods(cli({ action: 'check', positionals: [broken] })), 'type error'),
        );

        // The command logs one line per archive it could not read, and the
        // suite captures it instead of letting it look like a failure.
        assert(text.includes('broken-check.red'), text);
        assert(text.includes('Not a ZIP archive'), text);
      } finally {
        rmSync(broken, { force: true });
      }
    });
  } finally {
    // Every case has run.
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

  return { title: 'mods-command', passed, failed, elapsed };
}

// Allow running this file directly (`node test/mods-command.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
