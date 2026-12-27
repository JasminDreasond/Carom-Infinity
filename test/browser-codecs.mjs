#!/usr/bin/env node
/**
 * Compares the Node.js and browser builds of the binary codecs.
 *
 * Both runtimes execute the real CLI over the same fixtures and every output
 * file must match byte for byte (or decode to the same JSON when the
 * container is zlib-compressed).
 *
 * @module test/browser-codecs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';
import { encodeCatalogText, serializeCatalog } from '../src/builders/utils/catalog.js';
import { buildApp, findBrowser, openPage, serveDirectory } from './lib/browser.mjs';
import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/**
 * Lists every file of a folder, recursively.
 *
 * @param {string} root Folder to walk.
 * @param {string} [prefix] Relative prefix.
 * @returns {Array<{ path: string, full: string }>} Files, sorted by path.
 */
function walk(root, prefix = '') {
  if (!existsSync(root)) return [];

  /** @type {Array<{ path: string, full: string }>} */
  const files = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    const path = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) files.push(...walk(full, path));
    else if (entry.isFile()) files.push({ path, full });
  }

  return files.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Builds the catalog fixture used by both runtimes.
 *
 * @returns {Buffer} The Windows-1252 catalog document.
 */
function catalogFixture() {
  return encodeCatalogText(
    serializeCatalog({
      class: 'CCatalogWebResponse',
      eol: '\r\n',
      header: [
        { key: 'Success', value: '1' },
        { key: 'SessionID', value: '4242' },
        { key: 'Download URL', value: 'https://example.test/downloads/' },
        { key: 'Image URL', value: 'https://example.test/images/' },
      ],
      columns: ['id', 'name', 'author', 'rounds'],
      entries: [
        { id: '1', name: 'Café Pack', author: 'Über', rounds: '10' },
        { id: '2', name: 'Second Pack', author: 'Alice', rounds: '20' },
      ],
    }),
  );
}

/**
 * Runs a CLI command with Node.js.
 *
 * @param {string} cwd Working directory.
 * @param {string[]} args Arguments.
 * @returns {void}
 */
function nodeCli(cwd, args) {
  execFileSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * Runs the whole fixture set with Node.js and returns the produced files.
 *
 * @param {Map<string, Buffer>} fixtures Input files.
 * @param {string} sandbox Scratch folder.
 * @returns {Map<string, Buffer>} Relative path to file contents.
 */
function runNode(fixtures, sandbox) {
  mkdirSync(sandbox, { recursive: true });

  for (const [name, data] of fixtures) {
    writeFileSync(join(sandbox, name), data);
  }

  const at = (name) => join(sandbox, name);

  nodeCli(ROOT, ['stats', 'decode', at('Stats.dat'), '-o', at('stats.json')]);
  nodeCli(ROOT, ['stats', 'encode', at('stats.json'), '-o', at('stats.dat')]);
  nodeCli(ROOT, ['stats', 'decode', at('stats.dat'), '-o', at('stats.roundtrip.json')]);
  nodeCli(ROOT, ['levelsets', 'decode', at('Levelsets.dat'), '-o', at('levelsets.json')]);
  nodeCli(ROOT, ['levelsets', 'encode', at('levelsets.json'), '-o', at('levelsets.dat')]);
  nodeCli(ROOT, ['levelsets', 'decode', at('levelsets.dat'), '-o', at('levelsets.roundtrip.json')]);
  nodeCli(ROOT, ['ricochet', 'decode', at('level.RicochetI'), '-o', at('level.json')]);
  nodeCli(ROOT, ['ricochet', 'encode', at('level.json'), '-o', at('level.bin')]);
  nodeCli(ROOT, ['ricochet', 'decode', at('level.bin'), '-o', at('level.roundtrip.json')]);
  nodeCli(ROOT, ['catalog', 'decode', at('catalog.txt'), '-o', at('catalog.json')]);
  nodeCli(ROOT, ['catalog', 'encode', at('catalog.json'), '-o', at('catalog-out.txt')]);
  nodeCli(ROOT, ['mods', 'extract', at('mod.red'), '-o', at('mod'), '--force']);
  nodeCli(ROOT, ['mods', 'pack', at('mod'), '-o', at('mod-packed.red'), '--force']);

  const files = new Map();

  for (const name of [
    'stats.json',
    'stats.dat',
    'stats.roundtrip.json',
    'levelsets.json',
    'levelsets.dat',
    'levelsets.roundtrip.json',
    'level.json',
    'level.bin',
    'level.roundtrip.json',
    'catalog.json',
    'catalog-out.txt',
    'mod-packed.red',
  ]) {
    files.set(name, readFileSync(at(name)));
  }

  for (const file of walk(join(sandbox, 'mod'))) {
    files.set(`mod/${file.path.split(sep).join('/')}`, readFileSync(file.full));
  }

  return files;
}

export async function run() {
  const started = performance.now();
  printSection('browser-codecs', 'Node.js and browser codecs produce the same bytes');

  const config = resolveConfig({});
  const gameDir = config.gameDir;
  const browser = findBrowser();
  const fixtures = new Map([
    ['Stats.dat', null],
    ['Levelsets.dat', null],
    ['level.RicochetI', null],
    ['mod.red', null],
    ['catalog.txt', null],
  ]);

  if (
    !existsSync(gameDir) ||
    !existsSync(join(gameDir, 'Stats.dat')) ||
    !existsSync(join(gameDir, 'Levelsets.dat'))
  ) {
    requireDump('browser-codecs');
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-codecs', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  if (browser === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no Chromium/Chrome found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-codecs', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  const roundsDir = join(gameDir, 'Rounds');
  const level = readdirSync(roundsDir)
    .filter((name) => /\.(ricocheti|ricochet|ricochetlw)$/i.test(name))
    .sort()[0];
  const mod = readdirSync(gameDir)
    .filter((name) => name.toLowerCase().endsWith('.red'))
    .sort()[0];

  if (level === undefined || mod === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no level or mod fixture found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-codecs', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  fixtures.set('Stats.dat', readFileSync(join(gameDir, 'Stats.dat')));
  fixtures.set('Levelsets.dat', readFileSync(join(gameDir, 'Levelsets.dat')));
  fixtures.set('level.RicochetI', readFileSync(join(roundsDir, level)));
  fixtures.set('mod.red', readFileSync(join(gameDir, mod)));
  fixtures.set('catalog.txt', catalogFixture());

  const sandbox = tempDir('carom-browser-codecs-');
  const nodeDir = join(sandbox, 'node');

  /** @type {Map<string, Buffer>} */
  let expected;

  try {
    expected = runNode(fixtures, nodeDir);
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(`Node reference failed: ${error instanceof Error ? error.message : error}`)}`,
    );
    return { title: 'browser-codecs', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  const outDir = await buildApp();
  const server = await serveDirectory(outDir, (request, response, url) => {
    if (url.pathname !== '/fixture') return false;

    const name = url.searchParams.get('name') ?? '';
    const data = fixtures.get(name);

    if (data === undefined) {
      response.statusCode = 404;
      response.end('Not found');
      return true;
    }

    response.setHeader('content-type', 'application/octet-stream');
    response.end(data);

    return true;
  });

  /** @type {Map<string, Buffer>} */
  const actual = new Map();

  try {
    const page = await openPage(server.url);

    try {
      const encoded = await page.evaluate(`(async () => {
        const toBase64 = (bytes) => {
          let binary = '';
          const chunk = 0x8000;

          for (let index = 0; index < bytes.length; index += chunk) {
            binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
          }

          return btoa(binary);
        };

        await window.carom.cli.mkdir('/workspace');

        for (const name of ${JSON.stringify([...fixtures.keys()])}) {
          const response = await fetch('/fixture?name=' + encodeURIComponent(name));
          await window.carom.cli.writeFile(
            '/workspace/' + name,
            new Uint8Array(await response.arrayBuffer()),
          );
        }

        const run = async (args) => {
          const result = await window.carom.cli.run(args);
          if (result.code !== 0) throw new Error(args.join(' ') + ': ' + result.output);
        };

        await run(['stats', 'decode', '/workspace/Stats.dat', '-o', '/workspace/stats.json']);
        await run(['stats', 'encode', '/workspace/stats.json', '-o', '/workspace/stats.dat']);
        await run(['stats', 'decode', '/workspace/stats.dat', '-o', '/workspace/stats.roundtrip.json']);
        await run(['levelsets', 'decode', '/workspace/Levelsets.dat', '-o', '/workspace/levelsets.json']);
        await run(['levelsets', 'encode', '/workspace/levelsets.json', '-o', '/workspace/levelsets.dat']);
        await run(['levelsets', 'decode', '/workspace/levelsets.dat', '-o', '/workspace/levelsets.roundtrip.json']);
        await run(['ricochet', 'decode', '/workspace/level.RicochetI', '-o', '/workspace/level.json']);
        await run(['ricochet', 'encode', '/workspace/level.json', '-o', '/workspace/level.bin']);
        await run(['ricochet', 'decode', '/workspace/level.bin', '-o', '/workspace/level.roundtrip.json']);
        await run(['catalog', 'decode', '/workspace/catalog.txt', '-o', '/workspace/catalog.json']);
        await run(['catalog', 'encode', '/workspace/catalog.json', '-o', '/workspace/catalog-out.txt']);
        await run(['mods', 'extract', '/workspace/mod.red', '-o', '/workspace/mod', '--force']);
        await run(['mods', 'pack', '/workspace/mod', '-o', '/workspace/mod-packed.red', '--force']);

        const files = {};

        for (const name of [
          'stats.json',
          'stats.dat',
          'stats.roundtrip.json',
          'levelsets.json',
          'levelsets.dat',
          'levelsets.roundtrip.json',
          'level.json',
          'level.bin',
          'level.roundtrip.json',
          'catalog.json',
          'catalog-out.txt',
          'mod-packed.red',
        ]) {
          files[name] = toBase64(await window.carom.cli.readFile('/workspace/' + name));
        }

        const pending = ['/workspace/mod'];

        while (pending.length > 0) {
          const dir = pending.shift();

          for (const entry of await window.carom.cli.list(dir)) {
            const full = dir + '/' + entry;
            const relative = full.slice('/workspace/'.length);

            try {
              await window.carom.cli.list(full);
              pending.push(full);
            } catch {
              files[relative] = toBase64(await window.carom.cli.readFile(full));
            }
          }
        }

        return files;
      })()`);

      for (const [name, value] of Object.entries(encoded)) {
        actual.set(name, Buffer.from(value, 'base64'));
      }
    } finally {
      await page.close();
    }
  } finally {
    await server.close();
  }

  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('every file is produced by both runtimes', () => {
    const missing = [...expected.keys()].filter((name) => !actual.has(name));
    const extra = [...actual.keys()].filter((name) => !expected.has(name));

    if (missing.length > 0) throw new Error(`missing in browser: ${missing.join(', ')}`);
    if (extra.length > 0) throw new Error(`unexpected in browser: ${extra.join(', ')}`);
  });

  // zlib (Node) and pako (browser) may compress the same content to
  // different bytes, so compressed containers are compared by decoding them
  // instead of by raw equality.
  const compressed = new Set(['stats.dat', 'levelsets.dat', 'level.bin']);

  for (const name of expected.keys()) {
    if (compressed.has(name)) continue;

    test(`${name} matches Node byte for byte`, () => {
      const left = expected.get(name);
      const right = actual.get(name);

      if (right === undefined) throw new Error('missing in browser');
      if (left.equals(right)) return;

      const limit = Math.min(left.length, right.length);
      let offset = 0;

      while (offset < limit && left[offset] === right[offset]) offset += 1;

      throw new Error(
        `differs at byte ${offset} (node ${left.length} B, browser ${right.length} B)`,
      );
    });
  }

  // Cross-check: Node must be able to decode the archives the browser wrote.
  for (const [binary, json] of [
    ['stats.dat', 'stats.json'],
    ['levelsets.dat', 'levelsets.json'],
    ['level.bin', 'level.json'],
  ]) {
    test(`Node decodes the browser ${binary}`, () => {
      const input = join(sandbox, `browser-${binary}`);
      const output = join(sandbox, `browser-${json}`);

      writeFileSync(input, actual.get(binary));

      const command =
        binary === 'stats.dat' ? 'stats' : binary === 'levelsets.dat' ? 'levelsets' : 'ricochet';

      nodeCli(ROOT, [command, 'decode', input, '-o', output]);

      const decoded = readFileSync(output);
      const reference = expected.get(json);

      if (!decoded.equals(reference)) {
        throw new Error(`decoded ${binary} does not match the Node output`);
      }
    });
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

  return { title: 'browser-codecs', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-codecs.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
