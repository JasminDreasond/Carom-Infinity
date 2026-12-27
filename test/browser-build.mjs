#!/usr/bin/env node
/**
 * Builds the dump twice — once with Node and once with the real production
 * browser bundle — and compares the `hash.json` manifests.
 *
 * @module test/browser-build
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';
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
 * @param {string} [prefix] Relative prefix used by the recursion.
 * @returns {Array<{ path: string, size: number }>} The files, sorted by path.
 */
function listGameFiles(root, prefix = '') {
  /** @type {Array<{ path: string, size: number }>} */
  const files = [];

  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;

    if (entry.isDirectory()) {
      files.push(...listGameFiles(full, relative));
    } else if (entry.isFile()) {
      files.push({ path: relative, size: statSync(full).size });
    }
  }

  return files.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Runs the regular Node build into `target` and returns its hash manifest.
 *
 * @param {string} gameDir Game installation folder.
 * @param {string} target Folder that receives `dump/`.
 * @returns {any} The parsed `hash.json`.
 */
function buildNodeReference(gameDir, target) {
  const dump = join(target, 'dump');

  execFileSync(
    process.execPath,
    [
      CLI,
      '--game',
      gameDir,
      '--dump',
      dump,
      '--extracted',
      join(target, 'extracted'),
      '--mode',
      'development',
      '--skip-movies',
      '--no-clean',
      '--no-color',
    ],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  return JSON.parse(readFileSync(join(dump, 'hash.json'), 'utf8'));
}

/**
 * Compares two hash manifests.
 *
 * @param {any} expected Node manifest.
 * @param {any} actual Browser manifest.
 * @returns {string[]} One line per difference.
 */
function compareHashes(expected, actual) {
  /** @type {string[]} */
  const differences = [];

  if (expected.algorithm !== actual.algorithm) {
    differences.push(`algorithm: ${actual.algorithm} != ${expected.algorithm}`);
  }

  if (expected.count !== actual.count) {
    differences.push(`count: ${actual.count} != ${expected.count}`);
  }

  const byFile = new Map(expected.files.map((entry) => [entry.file, entry]));

  for (const entry of actual.files) {
    const reference = byFile.get(entry.file);

    if (reference === undefined) {
      differences.push(`${entry.file}: unexpected file`);
      continue;
    }

    byFile.delete(entry.file);

    if (reference.hash !== entry.hash) {
      differences.push(`${entry.file}: ${entry.hash} != ${reference.hash}`);
    } else if (reference.size !== entry.size) {
      differences.push(`${entry.file}: size ${entry.size} != ${reference.size}`);
    }
  }

  for (const file of byFile.keys()) {
    differences.push(`${file}: missing`);
  }

  return differences;
}

export async function run() {
  const started = performance.now();
  printSection('browser-build', 'the browser build produces the same hashes as Node');

  const config = resolveConfig({});
  const gameDir = config.gameDir;

  if (!existsSync(gameDir)) {
    requireDump('browser-build');
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-build', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  if (findBrowser() === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no Chromium/Chrome found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-build', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  /** @type {any} */
  let node;
  /** @type {any} */
  let browser;

  try {
    console.log(`  ${c.gray('building the Node reference…')}`);
    node = buildNodeReference(gameDir, tempDir('carom-browser-build-'));
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(error instanceof Error ? error.message : String(error))}`,
    );
    return { title: 'browser-build', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  const outDir = await buildApp();
  const files = listGameFiles(gameDir);
  const server = await serveDirectory(outDir, (request, response, url) => {
    if (url.pathname === '/files') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(files));
      return true;
    }

    if (url.pathname === '/file') {
      const relative = url.searchParams.get('path') ?? '';
      const target = join(gameDir, ...relative.split('/'));

      if (!target.startsWith(gameDir)) {
        response.statusCode = 400;
        response.end('Invalid path');
        return true;
      }

      try {
        response.setHeader('content-type', 'application/octet-stream');
        response.end(readFileSync(target));
      } catch (error) {
        response.statusCode = 404;
        response.end(String(error));
      }

      return true;
    }

    return false;
  });

  try {
    console.log(`  ${c.gray('building in the browser (headless)…')}`);
    const page = await openPage(server.url);

    try {
      const result = await page.evaluate(`window.carom.build.dump(${JSON.stringify(files)})`);

      browser = result.hash;
    } finally {
      await page.close();
    }
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(error instanceof Error ? error.message : String(error))}`,
    );
    await server.close();
    return { title: 'browser-build', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

  await server.close();

  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('the browser build produced a hash manifest', () => {
    if (!Array.isArray(browser?.files) || browser.files.length === 0) {
      throw new Error('hash.json has no files');
    }
  });

  test('every file has the same digest as the Node build', () => {
    const differences = compareHashes(node, browser);

    if (differences.length > 0) {
      const preview = differences.slice(0, 10).join('\n      ');

      throw new Error(
        `${differences.length} difference(s):\n      ${preview}${differences.length > 10 ? '\n      …' : ''}`,
      );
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
      console.log(
        `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
      );
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'browser-build', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-build.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
