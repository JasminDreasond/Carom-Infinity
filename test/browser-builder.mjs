#!/usr/bin/env node
/**
 * Exercises the virtual file system the browser builder runs on.
 *
 * The full pipeline is bundled and driven by Vite in the real client, where the
 * backend is OPFS (`tiny-essentials`). Node has no OPFS, so the check swaps the
 * backend for `node:fs/promises` and verifies the contract the pipeline relies
 * on (`node:fs` and `node:fs/promises` in the window).
 *
 * @module test/browser-builder
 */
import { mkdtemp, rm } from 'node:fs/promises';
import * as nodeFs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  access,
  copyFile,
  createDefaultBackend,
  detectVfsPlatform,
  mkdir,
  mkdtemp as makeTempDir,
  mountFile,
  open,
  readFile,
  readFileSync,
  readdir,
  readdirSync,
  resetVfs,
  rm as remove,
  stat,
  statSync,
  unlink,
  writeFile,
  writeFileSync,
} from '../src/builders/browser/vfs.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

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
  printSection('browser-builder', 'the virtual file system of the browser builder');

  const sandbox = await mkdtemp(join(tmpdir(), 'carom-browser-builder-'));
  const mount = join(sandbox, 'build');

  /**
   * Resets the VFS on a fresh backend.
   *
   * @returns {void}
   */
  const setup = () => {
    resetVfs({ backend: nodeFs, mount });
  };

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  try {
    test('writes and reads files synchronously', () => {
      setup();
      writeFileSync('/a/b/c.txt', 'hello', 'utf8');

      if (readFileSync('/a/b/c.txt', 'utf8') !== 'hello') throw new Error('wrong content');
      if (!statSync('/a/b/c.txt').isFile()) throw new Error('not a file');
    });

    test('decodes utf8 and latin1', async () => {
      setup();
      writeFileSync('/latin1.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9]));
      writeFileSync('/utf8.txt', 'café', 'utf8');

      if ((await readFile('/latin1.txt', 'latin1')) !== 'café') throw new Error('latin1');
      if ((await readFile('/utf8.txt', 'utf8')) !== 'café') throw new Error('utf8');
    });

    test('creates missing parent folders on write', async () => {
      setup();
      await writeFile('/deep/folder/file.bin', new Uint8Array([1, 2, 3]));

      if ((await stat('/deep/folder/file.bin')).size !== 3) throw new Error('wrong size');
      if ((await readFile('/deep/folder/file.bin')).length !== 3) throw new Error('wrong bytes');
    });

    test('lists directories with and without dirents', async () => {
      setup();
      await mkdir('/dir', { recursive: true });
      await writeFile('/dir/a.txt', 'a');
      await writeFile('/dir/b.txt', 'b');

      const names = (await readdir('/dir')).sort();
      if (names.join(',') !== 'a.txt,b.txt') throw new Error(names.join(','));

      const entries = readdirSync('/dir', { withFileTypes: true });
      if (entries.some((entry) => typeof entry === 'string' || !entry.isFile())) {
        throw new Error('wrong dirents');
      }
    });

    test('mounts lazy files and loads them once', async () => {
      setup();

      let loads = 0;
      mountFile('/game/data.dat', {
        size: 3,
        loader: async () => {
          loads += 1;
          return new Uint8Array([4, 5, 6]);
        },
      });

      if (caught(() => readFileSync('/game/data.dat')) === null) {
        throw new Error('sync read of a lazy file should throw');
      }

      const first = await readFile('/game/data.dat');
      const second = await readFile('/game/data.dat');

      if (loads !== 1) throw new Error(`loaded ${loads} time(s)`);
      if (first[0] !== 4 || second[2] !== 6) throw new Error('wrong bytes');
    });

    test('copies and removes files', async () => {
      setup();
      await writeFile('/from.txt', 'copy me');
      await copyFile('/from.txt', '/nested/to.txt');

      if ((await readFile('/nested/to.txt', 'utf8')) !== 'copy me') throw new Error('copy');

      await unlink('/from.txt');
      if (caught(() => statSync('/from.txt')) === null) throw new Error('not removed');

      await remove('/nested', { recursive: true });
      if (caught(() => statSync('/nested')) === null) throw new Error('not removed recursively');
    });

    test('exposes a FileHandle for open()', async () => {
      setup();
      await writeFile('/handle.bin', new Uint8Array([9, 8, 7]));
      await access('/handle.bin');

      const handle = await open('/handle.bin');
      const buffer = new Uint8Array(3);
      const { bytesRead } = await handle.read(buffer, 0, 3, 0);

      await handle.close();

      if (bytesRead !== 3 || buffer[0] !== 9 || buffer[2] !== 7) throw new Error('wrong bytes');
    });

    test('creates temporary folders', async () => {
      setup();
      const folder = await makeTempDir('/tmp/carom-');

      if (!statSync(folder).isDirectory()) throw new Error('not a directory');
    });

    test('uses the Node.js file system outside the browser', async () => {
      if (detectVfsPlatform() !== 'node') {
        throw new Error(`unexpected platform: ${detectVfsPlatform()}`);
      }

      const target = join(sandbox, 'node-backend.txt');
      const backend = createDefaultBackend('node');

      await backend.writeFile(target, new TextEncoder().encode('node'));
      if ((await nodeFs.readFile(target, 'utf8')) !== 'node') throw new Error('wrong bytes');
    });
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }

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

  return { title: 'browser-builder', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-builder.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
