#!/usr/bin/env node
/**
 * Exercises the CLI in a real browser against the production bundle.
 *
 * @module test/browser-cli
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';
import { buildApp, findBrowser, openPage, serveDirectory } from './lib/browser.mjs';
import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * Returns the body of a fixture, or `undefined` when it does not exist.
 *
 * @param {string} gameDir Game installation folder.
 * @param {string} name Fixture name.
 * @returns {Buffer | undefined} The fixture bytes.
 */
function fixture(gameDir, name) {
  const file = join(gameDir, name);

  return existsSync(file) ? readFileSync(file) : undefined;
}

export async function run() {
  const started = performance.now();
  printSection('browser-cli', 'the developer CLI runs in the browser');

  const config = resolveConfig({});
  const gameDir = config.gameDir;
  const browser = findBrowser();

  if (
    !existsSync(gameDir) ||
    fixture(gameDir, 'Stats.dat') === undefined ||
    fixture(gameDir, 'Levelsets.dat') === undefined
  ) {
    requireDump('browser-cli');
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-cli', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  if (browser === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no Chromium/Chrome found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-cli', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  const outDir = await buildApp();
  const server = await serveDirectory(outDir, (request, response, url) => {
    if (url.pathname !== '/file') return false;

    const name = url.searchParams.get('name') ?? '';

    if (!['Stats.dat', 'Levelsets.dat'].includes(name)) {
      response.statusCode = 404;
      response.end('Not found');
      return true;
    }

    response.setHeader('content-type', 'application/octet-stream');
    response.end(readFileSync(join(gameDir, name)));

    return true;
  });

  /** @type {any} */
  let payload;

  try {
    const page = await openPage(server.url);

    try {
      payload = await page.evaluate(`(async () => {
        await window.carom.cli.mkdir('/workspace');

        for (const name of ['Stats.dat', 'Levelsets.dat']) {
          const response = await fetch('/file?name=' + name);
          await window.carom.cli.writeFile(
            '/workspace/' + name,
            new Uint8Array(await response.arrayBuffer()),
          );
        }

        const help = await window.carom.cli.run(['--help']);
        const list = await window.carom.cli.run(['--list']);
        const stats = await window.carom.cli.run(['stats', 'decode', '/workspace/Stats.dat']);
        const levelsets = await window.carom.cli.run([
          'levelsets',
          'decode',
          '/workspace/Levelsets.dat',
        ]);
        const mods = await window.carom.cli.run(['mods', 'list', '/workspace']);
        const drm = await window.carom.cli.inspectLicense('/workspace', {
          platform: 'linux',
          home: '/',
        });

        return { help, list, stats, levelsets, mods, drm };
      })()`);
    } finally {
      await page.close();
    }
  } finally {
    await server.close();
  }

  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('--help prints the usage', () => {
    if (payload.help.code !== 0) throw new Error(`exit ${payload.help.code}`);
    if (!payload.help.output.includes('Usage:')) throw new Error(payload.help.output);
  });

  test('--list prints the builders', () => {
    for (const name of ['sprites', 'levels', 'audio']) {
      if (!payload.list.output.includes(name)) throw new Error(`missing ${name}`);
    }
  });

  test('stats decode reads a real Stats.dat', () => {
    if (payload.stats.code !== 0) throw new Error(payload.stats.output);
    const parsed = JSON.parse(payload.stats.output);
    if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
  });

  test('levelsets decode reads a real Levelsets.dat', () => {
    if (payload.levelsets.code !== 0) throw new Error(payload.levelsets.output);
    const parsed = JSON.parse(payload.levelsets.output);
    if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
  });

  test('mods list works on the virtual workspace', () => {
    if (payload.mods.code !== 0) throw new Error(payload.mods.output);
  });

  test('the licence gate still runs in the browser', () => {
    if (!payload.drm.steps.some((step) => step.message === 'platform linux')) {
      throw new Error(JSON.stringify(payload.drm.steps));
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

  return { title: 'browser-cli', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-cli.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
