#!/usr/bin/env node
/**
 * Exercises the CLI in a real browser.
 *
 * The whole point of the browser CLI is that the desktop executable does not
 * need Node.js, so the check boots headless Chromium, writes the real
 * `Stats.dat` and `Levelsets.dat` into the OPFS workspace and runs the same
 * `runCli()` the console calls.
 *
 * @module test/browser-cli
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

import { resolveConfig } from '../src/builders/config.js';
import { findBrowser } from './lib/browser.mjs';
import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TIMEOUT_MS = 2 * 60 * 1000;

const ENTRY = `
import { runCli } from '#builders/browser/cli.js';
import { mkdir, writeFile } from '#builders/browser/vfs.js';
import { inspectLicense } from '#drm/index.js';

window.run = async () => {
  const send = (payload) =>
    fetch('/result', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

  try {
    await mkdir('/workspace', { recursive: true });

    for (const name of ['Stats.dat', 'Levelsets.dat']) {
      const response = await fetch('/file?name=' + name);
      if (!response.ok) throw new Error('could not read ' + name);
      await writeFile('/workspace/' + name, new Uint8Array(await response.arrayBuffer()));
    }

    const help = await runCli(['--help']);
    const list = await runCli(['--list']);
    const stats = await runCli(['stats', 'decode', '/workspace/Stats.dat']);
    const levelsets = await runCli(['levelsets', 'decode', '/workspace/Levelsets.dat']);
    const mods = await runCli(['mods', 'list', '/workspace']);
    const drm = inspectLicense('/workspace', { platform: 'linux', home: '/' });

    await send({ status: 'ok', help, list, stats, levelsets, mods, drm });
  } catch (error) {
    await send({ status: 'error', message: error && error.stack ? error.stack : String(error) });
  }
};
`;

export async function run() {
  const started = performance.now();
  printSection('browser-cli', 'the developer CLI runs in the browser');

  const config = resolveConfig({});
  const gameDir = config.gameDir;
  const browser = findBrowser();
  const fixtures = ['Stats.dat', 'Levelsets.dat'].map((name) => join(gameDir, name));

  if (!existsSync(gameDir) || !fixtures.every((file) => existsSync(file))) {
    requireDump('browser-cli');
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-cli', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  if (browser === undefined) {
    console.log(`  ${c.yellow(glyph.skip)} no Chromium/Chrome found, skipping`);
    printResult({ passed: 0, failed: 0, elapsed: performance.now() - started });
    return { title: 'browser-cli', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  const sandbox = tempDir('carom-browser-cli-');
  const outDir = join(sandbox, 'dist');
  const profile = join(sandbox, 'profile');

  await build({
    root: ROOT,
    logLevel: 'error',
    build: {
      outDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        input: 'virtual:carom-browser-cli-test',
        output: { entryFileNames: 'entry.js' },
      },
    },
    plugins: [
      {
        name: 'carom:browser-cli-test-entry',
        enforce: 'pre',
        resolveId(id) {
          return id === 'virtual:carom-browser-cli-test'
            ? '\0virtual:carom-browser-cli-test'
            : null;
        },
        load(id) {
          return id === '\0virtual:carom-browser-cli-test' ? ENTRY : null;
        },
      },
    ],
  });

  let resolveResult = () => {};
  let rejectResult = () => {};

  const result = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/') {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        '<!doctype html><html><body><script type="module">import "/entry.js"; window.run();</script></body></html>',
      );
      return;
    }

    if (url.pathname === '/file') {
      const name = url.searchParams.get('name') ?? '';

      if (!['Stats.dat', 'Levelsets.dat'].includes(name)) {
        response.statusCode = 404;
        response.end('Not found');
        return;
      }

      response.setHeader('content-type', 'application/octet-stream');
      response.end(readFileSync(join(gameDir, name)));
      return;
    }

    if (url.pathname === '/result' && request.method === 'POST') {
      const chunks = [];

      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        response.end('ok');

        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

          if (payload.status === 'ok') resolveResult(payload);
          else rejectResult(new Error(payload.message ?? 'The browser CLI failed.'));
        } catch (error) {
          rejectResult(/** @type {Error} */ (error));
        }
      });
      return;
    }

    try {
      const file = join(outDir, url.pathname === '/' ? 'entry.js' : url.pathname);
      const body = readFileSync(file);

      response.setHeader(
        'content-type',
        file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
      );
      response.end(body);
    } catch {
      response.statusCode = 404;
      response.end('Not found');
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  const child = spawn(
    browser,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--mute-audio',
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${port}/`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let output = '';
  child.stdout.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-8192);
  });
  child.stderr.on('data', (chunk) => {
    output = `${output}${chunk}`.slice(-8192);
  });

  let timer;
  /** @type {any} */
  let payload;

  try {
    payload = await Promise.race([
      result,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`The browser CLI timed out after ${TIMEOUT_MS} ms.\n${output}`)),
          TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    await new Promise((resolve) => server.close(resolve));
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
