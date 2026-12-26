#!/usr/bin/env node
/**
 * Builds the dump twice — once with Node and once in a real browser — and
 * compares the `hash.json` manifests.
 *
 * The unit checks in [`browser-builder.mjs`](browser-builder.mjs) exercise the
 * virtual file system, but only a real browser proves that the OPFS backend,
 * the Node polyfills and the canvas image codec produce the same bytes as the
 * CLI. This check closes that gap:
 *
 * 1. it runs the regular Node build into a throw-away folder;
 * 2. it bundles the browser builder with Vite and runs it in headless Chromium;
 * 3. it compares every digest of `dump/hash.json` between the two builds.
 *
 * The check needs the game installation and a Chromium/Chrome binary. It is
 * skipped when either is missing; set `CHROMIUM_PATH` (or `CHROME_PATH`) to
 * point at a browser that is not on the `PATH`.
 *
 * @module test/browser-build
 */
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

import { resolveConfig } from '../src/builders/config.js';
import { requireDump } from './lib/env.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/** How long a browser build may take before it is considered stuck. */
const TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Entry point injected into the browser bundle.
 *
 * It runs the real `buildDumpInBrowser()`, extracts `hash.json` from the
 * archive it produced and posts it back to the test server.
 */
const ENTRY = `
import { Buffer } from 'buffer';

import { buildDumpInBrowser } from '#builders/browser/index.js';
import { listZipEntries, readZipEntry } from '#builders/zip/zip.js';

window.run = async () => {
  const send = (payload) =>
    fetch('/result', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

  try {
    const files = await (await fetch('/files')).json();
    const archive = Buffer.from(
      await buildDumpInBrowser({
        files,
        read: async (path) =>
          new Uint8Array(
            await (await fetch('/file?path=' + encodeURIComponent(path))).arrayBuffer(),
          ),
        log: (line) => {
          fetch('/log', { method: 'POST', body: line }).catch(() => {});
        },
      }),
    );

    const entry = listZipEntries(archive).find((item) => item.name === 'hash.json');
    if (entry === undefined) throw new Error('hash.json is missing from the archive');

    const hash = JSON.parse(new TextDecoder().decode(await readZipEntry(archive, entry)));

    await send({ status: 'ok', hash });
  } catch (error) {
    await send({
      status: 'error',
      message: error && error.stack ? error.stack : String(error),
    });
  }
};
`;

/**
 * Finds an executable in `PATH`.
 *
 * @param {string[]} names Candidate file names.
 * @returns {string | undefined} Absolute path of the first match.
 */
function findInPath(names) {
  const paths = (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':');
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];

  for (const name of names) {
    for (const folder of paths) {
      if (folder.length === 0) continue;

      for (const extension of extensions) {
        const candidate = join(folder, `${name}${extension}`);

        if (existsSync(candidate)) return candidate;
      }
    }
  }

  return undefined;
}

/**
 * Finds a Chromium-compatible browser.
 *
 * @returns {string | undefined} Absolute path of the browser, if any.
 */
function findBrowser() {
  for (const key of ['CHROMIUM_PATH', 'CHROME_PATH', 'BROWSER_PATH']) {
    const value = process.env[key];
    if (value !== undefined && existsSync(value)) return value;
  }

  if (process.platform === 'darwin') {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (existsSync(chrome)) return chrome;
  }

  return findInPath([
    'chromium',
    'chromium-browser',
    'google-chrome',
    'google-chrome-stable',
    'microsoft-edge',
    'msedge',
    'chrome',
  ]);
}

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
 * Bundles the browser builder and runs it in headless Chromium.
 *
 * @param {string} gameDir Game installation folder.
 * @param {string} sandbox Scratch folder.
 * @returns {Promise<any>} The `hash.json` produced by the browser build.
 */
async function buildBrowserReference(gameDir, sandbox) {
  const outDir = join(sandbox, 'dist');
  const profile = join(sandbox, 'profile');
  const files = listGameFiles(gameDir);
  const browser = findBrowser();

  if (browser === undefined) throw new Error('No Chromium/Chrome browser was found.');

  await mkdir(profile, { recursive: true });

  await build({
    root: ROOT,
    logLevel: 'error',
    build: {
      outDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        input: 'virtual:carom-browser-build-test',
        output: { entryFileNames: 'entry.js' },
      },
    },
    plugins: [
      {
        name: 'carom:browser-build-test-entry',
        enforce: 'pre',
        resolveId(id) {
          return id === 'virtual:carom-browser-build-test'
            ? '\0virtual:carom-browser-build-test'
            : null;
        },
        load(id) {
          return id === '\0virtual:carom-browser-build-test' ? ENTRY : null;
        },
      },
    ],
  });

  /** @type {(result: any) => void} */
  let resolveResult = () => {};
  /** @type {(error: Error) => void} */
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

    if (url.pathname === '/files') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(files));
      return;
    }

    if (url.pathname === '/file') {
      const relative = url.searchParams.get('path') ?? '';
      const target = join(gameDir, ...relative.split('/'));

      if (!target.startsWith(gameDir)) {
        response.statusCode = 400;
        response.end('Invalid path');
        return;
      }

      try {
        response.setHeader('content-type', 'application/octet-stream');
        response.end(readFileSync(target));
      } catch (error) {
        response.statusCode = 404;
        response.end(String(error));
      }
      return;
    }

    if (url.pathname === '/log' && request.method === 'POST') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        if (process.env.RI_BROWSER_DEBUG) {
          console.log('[browser]', Buffer.concat(chunks).toString('utf8'));
        }
        response.end('ok');
      });
      return;
    }

    if (url.pathname === '/result' && request.method === 'POST') {
      const chunks = [];

      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        response.end('ok');

        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

          if (payload.status === 'ok') resolveResult(payload.hash);
          else rejectResult(new Error(payload.message ?? 'The browser build failed.'));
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
  try {
    return await Promise.race([
      result,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`The browser build timed out after ${TIMEOUT_MS} ms.\n${output}`)),
          TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
    await new Promise((resolve) => server.close(resolve));
  }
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

  const sandbox = tempDir('carom-browser-build-');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  /** @type {any} */
  let node;
  /** @type {any} */
  let browser;

  try {
    console.log(`  ${c.gray('building the Node reference…')}`);
    node = buildNodeReference(gameDir, join(sandbox, 'node'));

    console.log(`  ${c.gray('building in the browser (headless)…')}`);
    browser = await buildBrowserReference(gameDir, sandbox);
  } catch (error) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red(error instanceof Error ? error.message : String(error))}`,
    );
    await rm(sandbox, { recursive: true, force: true });
    return { title: 'browser-build', passed: 0, failed: 1, elapsed: performance.now() - started };
  }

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

  await rm(sandbox, { recursive: true, force: true });

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'browser-build', passed, failed, elapsed };
}

// Allow running this file directly (`node test/browser-build.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
