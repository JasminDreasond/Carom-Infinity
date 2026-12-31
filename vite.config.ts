import { existsSync, readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';
import { nodePolyfills, type PolyfillOptions } from 'vite-plugin-node-polyfills';

import { assertDevEnvironment } from './scripts/dev-guard.mjs';
import { caromManifest } from './scripts/manifest.mjs';

type ProjectConfig = Record<string, unknown>;

const host = process.env.TAURI_DEV_HOST;

/** Absolute path of a browser shim under `src/builders/browser/`. */
function browserShim(name: string): string {
  return fileURLToPath(new URL(`./src/builders/browser/${name}`, import.meta.url));
}

/**
 * Node built-ins the builder imports that have to be replaced instead of
 * polyfilled.
 *
 * They go through the `overrides` option of `nodePolyfills()` so the plugin
 * swaps them before its own mock.
 */
const BROWSER_SHIMS: NonNullable<PolyfillOptions['overrides']> = {
  // `fs` is a folder: the plugin appends `/promises` to the override, which
  // resolves to `fs/promises.js` next to `fs/index.js`.
  fs: browserShim('fs'),
  child_process: browserShim('child-process.js'),
  module: browserShim('module.js'),
  os: browserShim('os.js'),
};

/**
 * Node built-ins the browser builder uses. Only these are polyfilled so the
 * client bundle stays small.
 */
const POLYFILLS: NonNullable<PolyfillOptions['include']> = [
  'assert',
  'buffer',
  'child_process',
  'crypto',
  'events',
  'fs',
  'module',
  'os',
  'path',
  'process',
  'stream',
  'string_decoder',
  'timers',
  'url',
  'util',
  'zlib',
];

const TRUTHY = new Set(['1', 'true', 'yes']);

/** One response of the development catalog proxy. */
interface ProxyResponse {
  status: number;
  headers: import('node:http').IncomingHttpHeaders;
  body: Buffer;
}

/**
 * Sends one request for the development catalog proxy.
 *
 * The gateway publishes an unreachable AAAA record, so the proxy pins IPv4
 * instead of making the browser wait for the TLS timeout.
 */
function proxyRequest(
  target: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
): Promise<ProxyResponse> {
  return new Promise((resolve, reject) => {
    const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = request(
      target,
      {
        method,
        family: 4,
        headers: {
          ...headers,
          ...(body === undefined ? {} : { 'content-length': String(body.length) }),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 502,
            headers: response.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );

    req.setTimeout(20_000, () => req.destroy(new Error('Catalog proxy timeout')));
    req.on('error', reject);
    if (body !== undefined && body.length > 0) req.write(body);
    req.end();
  });
}

/** Follows redirects for the development catalog proxy. */
async function proxyFetch(
  target: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | undefined,
  redirects = 0,
): Promise<ProxyResponse> {
  const response = await proxyRequest(target, method, headers, body);

  if (
    response.status >= 300 &&
    response.status < 400 &&
    typeof response.headers.location === 'string' &&
    redirects < 5
  ) {
    return proxyFetch(
      new URL(response.headers.location, target),
      'GET',
      {},
      undefined,
      redirects + 1,
    );
  }

  return response;
}

function isRecord(value: unknown): value is ProjectConfig {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reads `ricochet.config.json` from the project root. */
function readConfig(): ProjectConfig {
  const file = join(process.cwd(), 'ricochet.config.json');
  if (!existsSync(file)) return {};

  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));

    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Reads `catalog_url` out of `ricochet.config.json`.
 *
 * The file is the CLI's, and it is the only place the level server is
 * configured, so the client is built against the same value instead of
 * growing a second setting.
 */
function readCatalogUrl(): string {
  const { catalog_url: url } = readConfig();

  return typeof url === 'string' ? url.trim() : '';
}

/**
 * Whether the browser build is allowed to build a game folder.
 *
 * It is off by default: building reads a whole folder from the user's disk
 * through the folder picker, which is a desktop-only convenience until the
 * project opts in with `browser_build: true`.
 */
function readBrowserBuild(): boolean {
  return readConfig().browser_build === true;
}

/** Reads a boolean out of the environment. */
function flag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;

  return TRUTHY.has(value.toLowerCase());
}

/**
 * Reads `version` from `package.json` for the browser bundle.
 *
 * `src/utils/version.mjs` reads it from disk with `node:fs`, which the browser
 * does not have, so the value is baked in at build time instead.
 */
function readAppVersion(): string {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));

    return isRecord(manifest) && typeof manifest.version === 'string' ? manifest.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // Compile-time constant, so the branch that is off costs nothing: a release
  // does not carry the test hooks at all.
  define: {
    // `window.carom` is a development tool: it is on while `vite` serves the
    // page and off in a release, unless `VITE_TEST_API` says otherwise.
    __TEST_API__: JSON.stringify(flag(process.env.VITE_TEST_API, command === 'serve')),
    // The level server the client opens when it is not told otherwise.
    __CATALOG_URL__: JSON.stringify(readCatalogUrl()),
    // Whether the browser tab may build r-dump.dat from a game folder.
    __BROWSER_BUILD__: JSON.stringify(readBrowserBuild()),
    // `version` of `package.json`, safe to read in the browser.
    __APP_VERSION__: JSON.stringify(readAppVersion()),
  },

  resolve: {
    alias: [
      // `sharp` is a native module; the browser build only needs the two
      // operations `src/builders/browser/sharp.js` implements with a canvas.
      { find: /^sharp$/, replacement: browserShim('sharp.js') },
    ],
  },

  plugins: [
    {
      name: 'carom-dev-guard',
      async configureServer() {
        await assertDevEnvironment(process.cwd());
      },
      async buildStart() {
        await assertDevEnvironment(process.cwd());
      },
    },
    {
      name: 'carom-catalog-proxy',
      configureServer(server) {
        const configured = readCatalogUrl();
        let allowedOrigin = '';

        try {
          if (configured.length > 0) allowedOrigin = new URL(configured).origin;
        } catch {
          allowedOrigin = '';
        }

        server.middlewares.use('/__catalog_proxy', async (request, response) => {
          const requestUrl = new URL(request.url ?? '/', 'http://localhost');
          const target = requestUrl.searchParams.get('url');

          try {
            if (target === null) throw new Error('Missing url');

            const parsed = new URL(target);

            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
              throw new Error('Unsupported protocol');
            }

            if (allowedOrigin.length > 0 && parsed.origin !== allowedOrigin) {
              throw new Error('Blocked origin');
            }

            const chunks: Buffer[] = [];

            for await (const chunk of request) chunks.push(Buffer.from(chunk));

            const headers: Record<string, string> = {};

            if (request.headers['user-agent'] !== undefined) {
              headers['user-agent'] = request.headers['user-agent'];
            }
            if (request.headers['content-type'] !== undefined) {
              headers['content-type'] = request.headers['content-type'];
            }

            const upstream = await proxyFetch(
              parsed,
              request.method ?? 'GET',
              headers,
              chunks.length === 0 || request.method === 'GET' || request.method === 'HEAD'
                ? undefined
                : Buffer.concat(chunks),
            );
            const contentType = upstream.headers['content-type'];

            response.statusCode = upstream.status;
            response.setHeader(
              'content-type',
              typeof contentType === 'string' ? contentType : 'application/octet-stream',
            );
            response.end(upstream.body);
          } catch (error) {
            response.statusCode = 502;
            response.setHeader('content-type', 'text/plain; charset=utf-8');
            response.end(error instanceof Error ? error.message : String(error));
          }
        });
      },
    },
    nodePolyfills({
      // Only the built-ins the builder (and its dependencies) import.
      include: POLYFILLS,
      overrides: BROWSER_SHIMS,
      globals: {
        Buffer: true,
        process: true,
      },
    }),
    // The web app manifest and the favicons are derived from `package.json` and
    // `src-tauri/tauri.conf.json`, so `vite` and `vite build` cannot disagree
    // with the desktop bundle about what the app is called.
    caromManifest(),
  ],

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**'],
    },
  },
}));
