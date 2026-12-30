#!/usr/bin/env node
/**
 * Exercises the dependency-free ZIP layer, the manifest tree writer and the
 * filesystem helpers.
 *
 * Everything is written under a throw-away folder in the OS temp dir and
 * removed afterwards, so the check runs without a game installation.
 *
 * @module test/zip
 */
import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createZip, DOS_EPOCH } from '../src/builders/zip/zip-writer.js';
import { listZipEntries, readZipEntry, restoreZipSignature } from '../src/builders/zip/zip.js';
import { zipDirectory } from '../src/builders/zip/archive.js';
import {
  sanitizeSegment,
  writeManifestIndex,
  writeManifestTree,
} from '../src/builders/utils/tree.js';
import {
  fileExists,
  stripExtension,
  toPosixRelative,
  walkFiles,
} from '../src/builders/utils/fs-utils.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/**
 * Runs `fn` and returns the thrown error, or `null`.
 *
 * @param {() => unknown} fn Function to run.
 * @returns {any} The thrown error, or `null`.
 */
function caught(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

export async function run() {
  const started = performance.now();
  printSection('zip', 'ZIP writer/reader, manifest tree and filesystem helpers');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  // ------------------------------------------------------------------ ZIP
  const files = [
    { name: 'a.txt', data: Buffer.from('hello') },
    { name: 'dir/b.bin', data: Buffer.from([0, 1, 2, 3, 4]) },
    { name: 'empty.txt', data: Buffer.alloc(0) },
  ];

  test('createZip → listZipEntries → readZipEntry (stored)', async () => {
    const archive = createZip(files);
    const entries = listZipEntries(archive);
    if (entries.length !== 3) throw new Error(`entries = ${entries.length}`);
    if (entries[0].name !== 'a.txt') throw new Error(entries[0].name);
    if (entries[0].method !== 0) throw new Error('not stored');

    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    for (const file of files) {
      const entry = byName.get(file.name);
      if (entry === undefined) throw new Error(`missing ${file.name}`);
      const data = await readZipEntry(archive, entry);
      if (!data.equals(file.data)) throw new Error(`content of ${file.name}`);
    }
  });

  test('createZip → readZipEntry (deflate)', async () => {
    const archive = createZip(files, { compression: 'deflate' });
    const entries = listZipEntries(archive);
    if (entries[0].method !== 8) throw new Error('not deflated');
    for (const entry of entries) {
      const original = files.find((file) => file.name === entry.name);
      if (!(await readZipEntry(archive, entry)).equals(original.data)) {
        throw new Error(`content of ${entry.name}`);
      }
    }
  });

  test('createZip normalises backslashes', () => {
    const archive = createZip([{ name: 'a\\b.txt', data: Buffer.from('x') }]);
    if (listZipEntries(archive)[0].name !== 'a/b.txt') throw new Error('not normalised');
  });

  test('reads a ZIP appended after another file', async () => {
    const archive = createZip(files);
    const appended = Buffer.concat([Buffer.from('MZ-stub-prefix'), archive]);
    const entries = listZipEntries(appended);

    if (entries.length !== files.length) throw new Error(`entries = ${entries.length}`);
    for (const entry of entries) {
      const original = files.find((file) => file.name === entry.name);
      if (!(await readZipEntry(appended, entry)).equals(original.data)) {
        throw new Error(`content of ${entry.name}`);
      }
    }
  });

  test('createZip rejects a duplicate entry', () => {
    const error = caught(() =>
      createZip([
        { name: 'a', data: Buffer.from('1') },
        { name: 'a', data: Buffer.from('2') },
      ]),
    );
    if (!(error instanceof RangeError)) throw new Error('expected a RangeError');
  });

  test('createZip rejects an invalid name', () => {
    for (const name of ['', '/absolute', 'C:\\\\windows']) {
      if (!(caught(() => createZip([{ name, data: Buffer.alloc(0) }])) instanceof TypeError)) {
        throw new Error(`accepted ${JSON.stringify(name)}`);
      }
    }
  });

  test('DOS_EPOCH is 1980-01-01', () => {
    if (DOS_EPOCH.getUTCFullYear() !== 1980) throw new Error('not 1980');
  });

  test('restoreZipSignature repairs a patched EOCD', () => {
    const archive = createZip(files);
    // Corrupt the EOCD signature the way data.dat does.
    const patched = Buffer.from(archive);
    const eocd = patched.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (eocd === -1) throw new Error('no EOCD');
    patched.write('RE', eocd, 'latin1');

    const error = caught(() => listZipEntries(patched));
    if (error === null) throw new Error('expected the patched archive to fail');

    restoreZipSignature(patched);
    if (listZipEntries(patched).length !== 3) throw new Error('not repaired');
  });

  test('restoreZipSignature rejects a non-ZIP', () => {
    if (!(caught(() => restoreZipSignature(Buffer.alloc(8))) instanceof RangeError)) {
      throw new Error('expected a RangeError');
    }
  });

  test('listZipEntries rejects a truncated archive', () => {
    if (!(caught(() => listZipEntries(Buffer.from('not a zip'))) instanceof RangeError)) {
      throw new Error('expected a RangeError');
    }
  });

  // -------------------------------------------------------------- sandbox
  const sandbox = tempDir('carom-zip-');

  // -------------------------------------------------------- zipDirectory
  test('zipDirectory packs a folder', async () => {
    const source = join(sandbox, 'source');
    mkdirSync(join(source, 'nested'), { recursive: true });
    writeFileSync(join(source, 'a.txt'), 'hello');
    writeFileSync(join(source, 'nested', 'b.txt'), 'world');

    const target = join(sandbox, 'out.zip');
    const result = await zipDirectory(source, target);
    if (result.files !== 2) throw new Error(`files = ${result.files}`);
    if (result.bytes <= 0) throw new Error('empty archive');

    const entries = listZipEntries(readFileSync(target));
    if (entries.length !== 2) throw new Error(`entries = ${entries.length}`);
    const names = entries.map((entry) => entry.name).sort();
    if (names[0] !== 'a.txt' || names[1] !== 'nested/b.txt') {
      throw new Error(JSON.stringify(names));
    }
  });

  // ------------------------------------------------------- manifest tree
  test('sanitizeSegment strips invalid characters', () => {
    if (sanitizeSegment('a<b>c:d"e|f?g*h') !== 'a_b_c_d_e_f_g_h') {
      throw new Error(sanitizeSegment('a<b>c:d"e|f?g*h'));
    }
    if (sanitizeSegment('') !== '_') throw new Error('empty');
    if (sanitizeSegment('..') !== '_') throw new Error('dotdot');
    if (sanitizeSegment('name. ') !== 'name') throw new Error('trailing');
  });

  test('writeManifestTree writes one file per entry', async () => {
    const root = join(sandbox, 'tree');
    const result = await writeManifestTree(root, {
      'Environments/Alien/Alien': { value: 1 },
      'Environments/Space/Space': { value: 2 },
    });

    if (result.count !== 2) throw new Error(`count = ${result.count}`);
    if (result.files['Environments/Alien/Alien'] !== 'Environments/Alien/Alien.json') {
      throw new Error(result.files['Environments/Alien/Alien']);
    }

    const written = JSON.parse(readFileSync(join(root, 'Environments/Alien/Alien.json'), 'utf8'));
    if (written.value !== 1) throw new Error('content');
  });

  test('writeManifestTree keeps the original extension', async () => {
    const root = join(sandbox, 'tree-ext');
    await writeManifestTree(root, { 'a/b': { value: 1 } }, { extension: '.Background' });
    const content = JSON.parse(readFileSync(join(root, 'a/b.Background.json'), 'utf8'));
    if (content.value !== 1) throw new Error('content');
  });

  test('writeManifestTree breaks collisions', async () => {
    const root = join(sandbox, 'tree-collide');
    const result = await writeManifestTree(root, { a: { value: 1 }, 'a~1': { value: 2 } });
    if (result.count !== 2) throw new Error('count');
    if (result.files.a === result.files['a~1']) throw new Error('collision not broken');
  });

  test('writeManifestTree rejects a non-object', async () => {
    let threw = false;
    try {
      // @ts-expect-error -- deliberately wrong type.
      await writeManifestTree(join(sandbox, 'x'), null);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a throw');
  });

  test('writeManifestIndex writes the index', async () => {
    const root = join(sandbox, 'index');
    mkdirSync(root, { recursive: true });
    await writeManifestIndex(root, 'things', { b: 'b.json', a: 'a.json' });
    const index = JSON.parse(readFileSync(join(root, 'things.json'), 'utf8'));
    const keys = Object.keys(index);
    if (keys[0] !== 'a' || keys[1] !== 'b') throw new Error(JSON.stringify(keys));
  });

  // ----------------------------------------------------------- fs-utils
  test('walkFiles returns files in order', () => {
    const root = join(sandbox, 'walk');
    mkdirSync(join(root, 'z'), { recursive: true });
    writeFileSync(join(root, 'b.txt'), 'b');
    writeFileSync(join(root, 'a.txt'), 'a');
    writeFileSync(join(root, 'z', 'c.txt'), 'c');

    const files = walkFiles(root).map((file) => toPosixRelative(root, file));
    if (files.join(',') !== 'a.txt,b.txt,z/c.txt') throw new Error(files.join(','));
  });

  test('walkFiles returns an empty list for a missing folder', () => {
    if (walkFiles(join(sandbox, 'nope')).length !== 0) throw new Error('not empty');
  });

  test('walkFiles rejects an empty path', () => {
    if (!(caught(() => walkFiles('')) instanceof TypeError)) throw new Error('expected a throw');
  });

  test('fileExists', async () => {
    if (!(await fileExists(sandbox))) throw new Error('sandbox not found');
    if (await fileExists(join(sandbox, 'nope'))) throw new Error('found a missing file');
  });

  test('stripExtension', () => {
    if (stripExtension('a/b/c.txt') !== 'a/b/c') throw new Error('strip');
    if (stripExtension('a/b/c') !== 'a/b/c') throw new Error('no extension');
  });

  test('toPosixRelative uses forward slashes', () => {
    const relative = toPosixRelative('/a', '/a/b/c.txt');
    if (relative !== 'b/c.txt') throw new Error(relative);
  });

  let passed = 0;
  let failed = 0;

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

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'zip', passed, failed, elapsed };
}

// Allow running this file directly (`node test/zip.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
