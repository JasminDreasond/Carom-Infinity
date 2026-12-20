#!/usr/bin/env node
/**
 * Exercises the `vssver2.scc` parser and the `scc` command.
 *
 * The fixtures are built in memory, so the check runs without a game
 * installation. It proves the byte layout documented in
 * [`src/builders/utils/scc.js`](../src/builders/utils/scc.js) and that the
 * command writes the decoded JSON where it is told to.
 *
 * @module test/scc
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isScc, parseScc } from '../src/builders/utils/scc.js';
import { runScc } from '../src/builders/scc/commands/scc.js';
import { captureConsole } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const HEADER_SIZE = 32;
const ENTRY_SIZE = 16;

/**
 * Builds a synthetic `.scc` buffer.
 *
 * @param {{ root: string; names: string[]; version?: number }} options Contents.
 * @returns {Buffer} The encoded file.
 */
function buildScc({ root, names, version = 1 }) {
  const header = Buffer.alloc(HEADER_SIZE);
  header.writeUInt16LE(0x1234, 0);
  header.writeUInt16LE(version, 2);
  header.writeUInt32LE(0x7e259eae, 4);
  Buffer.from('b32b334ab206d2ff787bcf69', 'hex').copy(header, 8);
  header.writeUInt32LE(0x11111111, 20);
  header.writeUInt32LE(0x22222222, 24);
  header.writeUInt32LE(names.length, 28);

  const entries = Buffer.alloc(names.length * ENTRY_SIZE);
  for (let index = 0; index < names.length; index += 1) {
    const base = index * ENTRY_SIZE;
    entries.writeUInt32LE(index + 1, base);
    entries.writeUInt32LE(0xa0 + index, base + 4);
    entries.writeUInt32LE(0xb0 + index, base + 8);
    entries.writeUInt32LE(2 + (index % 3), base + 12);
  }

  const strings = [root, ...names].map((value) => `${value}\0`).join('');

  return Buffer.concat([header, entries, Buffer.from(strings, 'latin1')]);
}

export async function run() {
  const started = performance.now();
  printSection('scc', 'vssver2.scc parser and command');

  /** @type {Array<[string, () => void | Promise<void>]>} */
  const assertions = [];

  const test = (name, body) => assertions.push([name, body]);

  /**
   * @param {() => void | Promise<void>} body
   * @returns {Promise<Error | null>}
   */
  const rejection = async (body) => {
    try {
      await body();
      return null;
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  };

  const fixture = buildScc({
    root: '$/Ricochet Infinity/Game/Data/Music/Alien',
    names: ['Alien Theme.ogg', 'Boss Theme.ogg', 'Credits.ogg'],
  });

  test('isScc accepts a valid header', () => {
    if (!isScc(fixture)) throw new Error('isScc returned false');
  });

  test('isScc rejects a short buffer', () => {
    if (isScc(Buffer.from([0x34, 0x12]))) throw new Error('accepted a short buffer');
  });

  test('isScc rejects a bad magic', () => {
    const bad = Buffer.from(fixture);
    bad.writeUInt16LE(0x9999, 0);
    if (isScc(bad)) throw new Error('accepted a bad magic');
  });

  test('parseScc reads the header', () => {
    const parsed = parseScc(fixture);
    if (parsed.version !== 1) throw new Error(`version = ${parsed.version}`);
    if (parsed.signature !== '0x7e259eae') throw new Error(parsed.signature);
    if (parsed.guid !== 'b32b334ab206d2ff787bcf69') throw new Error(parsed.guid);
    if (parsed.root !== '$/Ricochet Infinity/Game/Data/Music/Alien') throw new Error(parsed.root);
  });

  test('parseScc reads every entry', () => {
    const parsed = parseScc(fixture);
    if (parsed.entries.length !== 3) throw new Error(`entries = ${parsed.entries.length}`);
    if (parsed.entries[0].name !== 'Alien Theme.ogg') throw new Error(parsed.entries[0].name);
    if (parsed.entries[1].id !== 2) throw new Error(String(parsed.entries[1].id));
    if (parsed.entries[2].flags !== 4) throw new Error(String(parsed.entries[2].flags));
  });

  test('parseScc rejects a buffer without a magic', () => {
    const error = (() => {
      try {
        parseScc(Buffer.alloc(HEADER_SIZE));
        return null;
      } catch (caught) {
        return caught;
      }
    })();
    if (error === null) throw new Error('expected a throw');
  });

  test('parseScc rejects a truncated entry table', () => {
    const truncated = Buffer.from(fixture);
    truncated.writeUInt32LE(9999, 28);
    const error = (() => {
      try {
        parseScc(truncated);
        return null;
      } catch (caught) {
        return caught;
      }
    })();
    if (error === null) throw new Error('expected a throw');
  });

  test('parseScc handles an empty index', () => {
    const parsed = parseScc(buildScc({ root: '$/empty', names: [] }));
    if (parsed.entries.length !== 0) throw new Error('expected no entries');
    if (parsed.root !== '$/empty') throw new Error(parsed.root);
  });

  const sandbox = tempDir('carom-scc-');

  let passed = 0;
  let failed = 0;

  try {
    const input = join(sandbox, 'vssver2.scc');
    const output = join(sandbox, 'out.json');
    writeFileSync(input, fixture);

    test('runScc writes the decoded JSON', async () => {
      await captureConsole(() => runScc({ positionals: [input], root: sandbox, out: output }));
      const parsed = JSON.parse(readFileSync(output, 'utf8'));
      if (parsed.entries.length !== 3) throw new Error('entries');
      if (parsed.entries[0].name !== 'Alien Theme.ogg') throw new Error('name');
    });

    test('runScc accepts a directory', async () => {
      const dirOut = join(sandbox, 'dir.json');
      await captureConsole(() => runScc({ positionals: [sandbox], root: sandbox, out: dirOut }));
      const parsed = JSON.parse(readFileSync(dirOut, 'utf8'));
      // The directory contains vssver2.scc, so it decodes one file.
      const decoded = Array.isArray(parsed) ? parsed : [parsed];
      if (decoded.length === 0) throw new Error('no files decoded');
    });

    test('runScc rejects a missing path', async () => {
      const error = await rejection(() => runScc({ positionals: [], root: sandbox }));
      if (error === null) throw new Error('expected a throw');
    });

    test('runScc rejects a file without the magic', async () => {
      const bogus = join(sandbox, 'bogus.scc');
      writeFileSync(bogus, Buffer.alloc(64));
      const error = await rejection(() =>
        runScc({ positionals: [bogus], root: sandbox, out: join(sandbox, 'x.json') }),
      );
      if (error === null) throw new Error('expected a throw');
    });

    for (const [name, body] of assertions) {
      try {
        await body();
        passed += 1;
      } catch (error) {
        failed += 1;
        console.log(
          `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
        );
      }
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'scc', passed, failed, elapsed };
}

// Allow running this file directly (`node test/scc.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
