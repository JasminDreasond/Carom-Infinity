/**
 * Helpers shared by the checks that drive a real browser.
 *
 * The browser tests run against the real production bundle (`vite build` with
 * the project `vite.config.ts`), served over HTTP and driven through the
 * Chrome DevTools Protocol. That way the polyfills, aliases, minification and
 * code splitting under test are exactly the ones that ship.
 *
 * @module test/lib/browser
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';

import { tempDir } from './temp.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** MIME types served by the static test server. */
const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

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
export function findBrowser() {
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
 * Builds the real production bundle of the client with the test hooks on.
 *
 * @returns {Promise<string>} Folder that received `dist/`.
 */
export async function buildApp() {
  const outDir = tempDir('carom-browser-app-');
  const previous = process.env.VITE_TEST_API;

  process.env.VITE_TEST_API = '1';

  try {
    await build({
      root: ROOT,
      logLevel: 'error',
      build: { outDir, emptyOutDir: true },
    });
  } finally {
    if (previous === undefined) delete process.env.VITE_TEST_API;
    else process.env.VITE_TEST_API = previous;
  }

  return outDir;
}

/**
 * Serves a folder over HTTP for the browser tests.
 *
 * @param {string} root Folder to serve.
 * @param {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse, url: URL) => boolean} [handler]
 *   Optional extra route handler. Returning `true` marks the request as handled.
 * @returns {Promise<{ url: string, close: () => Promise<void> }>} The server handle.
 */
export async function serveDirectory(root, handler) {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (handler?.(request, response, url) === true) return;

    const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = join(root, pathname);

    if (!file.startsWith(root)) {
      response.statusCode = 403;
      response.end('Forbidden');
      return;
    }

    try {
      const body = readFileSync(file);

      response.setHeader(
        'content-type',
        MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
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

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/**
 * Finds a free TCP port.
 *
 * @returns {Promise<number>} The port.
 */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = createNetServer();

    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;

      server.close(() => resolve(port));
    });
  });
}

/**
 * Opens a page of the built client in headless Chromium and exposes a small
 * `evaluate()` helper backed by the Chrome DevTools Protocol.
 *
 * @param {string} url Page to open.
 * @param {{ timeout?: number }} [options] Open options.
 * @returns {Promise<{ evaluate: <T>(expression: string) => Promise<T>, close: () => Promise<void> }>}
 *   The page handle.
 */
export async function openPage(url, options = {}) {
  const browser = findBrowser();

  if (browser === undefined) throw new Error('No Chromium/Chrome browser was found.');

  const timeout = options.timeout ?? 60_000;
  const port = await freePort();
  const profile = tempDir('carom-browser-profile-');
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
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let output = '';
  const capture = (chunk) => {
    output = `${output}${chunk}`.slice(-8192);
  };

  child.stdout.on('data', capture);
  child.stderr.on('data', capture);

  const close = async () => {
    child.kill('SIGKILL');
  };

  try {
    let target;

    for (let attempt = 0; attempt < 200 && target === undefined; attempt += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();

        target = list.find((entry) => entry.type === 'page');
      } catch {
        // The DevTools endpoint is not ready yet.
      }

      if (target === undefined) await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (target === undefined) throw new Error(`Chromium did not start.\n${output}`);

    const socket = new WebSocket(target.webSocketDebuggerUrl);

    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(new Error(`Could not connect to Chromium.\n${output}`));
    });

    let nextId = 0;
    const pending = new Map();

    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));

      if (message.id !== undefined && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    };

    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const id = ++nextId;

        pending.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      });

    const evaluate = async (expression) => {
      const response = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });

      if (response.result?.exceptionDetails !== undefined) {
        const details = response.result.exceptionDetails;

        throw new Error(
          details.exception?.description ?? details.text ?? 'The page threw an error.',
        );
      }

      return response.result?.result?.value;
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url });

    const deadline = Date.now() + timeout;
    let ready = false;

    while (Date.now() < deadline) {
      ready = Boolean(await evaluate('Boolean(window.carom)').catch(() => false));

      if (ready) break;

      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (!ready) throw new Error(`The test API never booted.\n${output}`);

    return {
      evaluate,
      async close() {
        socket.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
