#!/usr/bin/env node
/**
 * Builds the website's web app manifest from the project files.
 *
 * The name, the description, the identifier and the version already exist —
 * in `package.json` and in `src-tauri/tauri.conf.json` — so the manifest is
 * derived from them instead of becoming a fourth place to keep in sync. That
 * also means it can be a *build artefact*: nothing is written to disk, Vite is
 * handed the object.
 *
 * It is wired in as a plugin, so `npm run dev` and `npm run build:vite` both
 * get it:
 *
 * ```ts
 * // vite.config.ts
 * import { caromManifest } from './scripts/manifest.mjs';
 *
 * export default defineConfig({ plugins: [caromManifest()] });
 * ```
 *
 * The plugin does three things:
 *
 * 1. Serves `/manifest.webmanifest` (and the favicons next to it) while Vite
 *    is serving the page.
 * 2. Emits the same files into the bundle on `vite build`.
 * 3. Injects the `<link>` and `<meta>` tags into `index.html`, so the document
 *    does not have to know a manifest exists.
 *
 * Run it directly to inspect the result:
 *
 * ```sh
 * npm run manifest                       # print it
 * npm run manifest -- --output public/manifest.webmanifest
 * ```
 *
 * @module scripts/manifest
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { logError, logInfo, style } from '../src/utils/logger.js';
import { FAVICON_ICO, FAVICONS } from './lib/favicons.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** File name the manifest is served and emitted as. */
export const MANIFEST_FILE = 'manifest.webmanifest';

/** Colour of the browser UI while the app is installed. */
export const THEME_COLOR = '#c0392b';

/** Colour behind the splash screen, before the first frame is drawn. */
export const BACKGROUND_COLOR = '#140b0b';

const USAGE = `Usage: npm run manifest -- [options]

Options:
  -o, --output <path>  Write the manifest to a file instead of stdout.
  -h, --help           Show this message.

The manifest is generated from package.json, src-tauri/tauri.conf.json and
scripts/lib/favicons.mjs.`;

/**
 * @param {string[]} argv
 * @returns {{ output: string | null; help: boolean }}
 * @throws {Error} When a flag is missing its value.
 */
function parseArgs(argv) {
  const options = { output: null, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-h' || arg === '--help') {
      options.help = true;
    } else if (arg === '-o' || arg === '--output') {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} requires a path.`);
      options.output = value;
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

/**
 * Reads and parses a JSON file, answering `{}` when it is not there.
 *
 * A missing `tauri.conf.json` is not an error: the website is useful on its
 * own, and the manifest falls back to `package.json`.
 *
 * @param {string} file Absolute path.
 * @returns {Promise<Record<string, any>>} The parsed document.
 */
async function readJson(file) {
  if (!existsSync(file)) return {};

  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw new Error(`manifest: ${file} is not valid JSON (${error.message})`);
  }
}

/**
 * Collects everything the manifest is built from.
 *
 * @param {string} root Project root.
 * @returns {Promise<{ pkg: Record<string, any>; tauri: Record<string, any> }>} The sources.
 */
export function readProject(root = ROOT) {
  return Promise.all([
    readJson(join(root, 'package.json')),
    readJson(join(root, 'src-tauri', 'tauri.conf.json')),
  ]).then(([pkg, tauri]) => ({ pkg, tauri }));
}

/**
 * Builds the manifest object.
 *
 * @param {object} project What {@link readProject} returned.
 * @param {ReadonlySet<string>} [available] Favicons that exist on disk.
 * @returns {Record<string, unknown>} The manifest, ready to be serialised.
 */
export function buildManifest({ pkg = {}, tauri = {} }, available = new Set()) {
  const carom = pkg.carom ?? {};
  const bundle = tauri.bundle ?? {};
  const name = tauri.productName ?? carom.name ?? pkg.name ?? 'Carom Infinity';

  return {
    $schema: 'https://json.schemastore.org/web-manifest-combined.json',
    id: '/',
    name,
    short_name: carom.shortName ?? name,
    description: pkg.description ?? bundle.shortDescription ?? '',
    lang: 'en',
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'landscape',
    theme_color: carom.themeColor ?? THEME_COLOR,
    background_color: carom.backgroundColor ?? BACKGROUND_COLOR,
    categories: ['games', 'entertainment'],
    icons: FAVICONS.filter(({ file }) => available.size === 0 || available.has(file)).map(
      ({ file, size, purpose }) => ({
        src: `/${file}`,
        sizes: `${size}x${size}`,
        type: 'image/png',
        purpose,
      }),
    ),
  };
}

/**
 * Reads the favicons {@link buildManifest} is allowed to advertise.
 *
 * @param {string} root Project root.
 * @returns {Promise<Map<string, Buffer>>} File name to contents.
 */
async function readFavicons(root) {
  const files = new Map();

  for (const { file } of FAVICONS) {
    const path = join(root, 'src', 'web', file);
    if (existsSync(path)) files.set(file, await readFile(path));
  }

  const ico = join(root, 'src', 'web', FAVICON_ICO);
  if (existsSync(ico)) files.set(FAVICON_ICO, await readFile(ico));

  return files;
}

/**
 * Loads everything the plugin serves, once.
 *
 * @param {string} root Project root.
 * @returns {() => Promise<{ json: string; files: Map<string, Buffer> }>} Memoised loader.
 */
function createLoader(root) {
  /** @type {Promise<{ json: string; files: Map<string, Buffer> }> | undefined} */
  let pending;

  return () => {
    pending ??= (async () => {
      const project = await readProject(root);
      const files = await readFavicons(root);
      const manifest = buildManifest(project, new Set(files.keys()));

      return { json: `${JSON.stringify(manifest, null, 2)}\n`, files };
    })();

    return pending;
  };
}

/**
 * The `<link>` and `<meta>` tags `index.html` needs to find the manifest.
 *
 * @returns {import('vite').HtmlTagDescriptor[]} Tags injected into `<head>`.
 */
function tags() {
  return [
    { tag: 'link', attrs: { rel: 'manifest', href: `/${MANIFEST_FILE}` }, injectTo: 'head' },
    {
      tag: 'link',
      attrs: { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' },
      injectTo: 'head',
    },
    {
      tag: 'link',
      attrs: { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' },
      injectTo: 'head',
    },
    { tag: 'link', attrs: { rel: 'icon', href: `/${FAVICON_ICO}` }, injectTo: 'head' },
    {
      tag: 'link',
      attrs: { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
      injectTo: 'head',
    },
    {
      tag: 'meta',
      attrs: { name: 'theme-color', content: THEME_COLOR },
      injectTo: 'head',
    },
  ];
}

/**
 * Vite plugin that serves and emits the manifest and the favicons.
 *
 * @param {object} [options] Plugin options.
 * @param {string} [options.root] Project root (defaults to this file's parent).
 * @returns {import('vite').Plugin} The plugin.
 */
export function caromManifest({ root = ROOT } = {}) {
  const load = createLoader(root);

  return {
    name: 'carom:manifest',
    // `pre` so the tags land before the ones a later plugin adds, and the
    // files are on disk by the time Vite starts resolving `/favicon.ico`.
    enforce: 'pre',

    async buildStart() {
      await load();
    },

    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0];

        load()
          .then(({ json, files }) => {
            if (path === `/${MANIFEST_FILE}`) {
              response.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
              response.end(json);
              return;
            }

            const file = files.get(path.slice(1));
            if (file === undefined) {
              next();
              return;
            }

            response.setHeader(
              'Content-Type',
              path.endsWith('.ico') ? 'image/x-icon' : 'image/png',
            );
            response.end(file);
          })
          .catch(next);
      });
    },

    async generateBundle() {
      const { json, files } = await load();

      this.emitFile({ type: 'asset', fileName: MANIFEST_FILE, source: json });

      for (const [name, source] of files) {
        this.emitFile({ type: 'asset', fileName: name, source });
      }
    },

    transformIndexHtml() {
      return tags();
    },
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(USAGE);
    return;
  }

  const { json } = await createLoader(ROOT)();

  if (options.output === null) {
    process.stdout.write(json);
    return;
  }

  await writeFile(options.output, json, 'utf8');
  logInfo(`${style.gray('wrote')} ${relative(process.cwd(), options.output)}`);
}

// Only when run as a command: `vite.config.ts` imports this file too.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    logError(style.bold('Could not build the manifest'));
    console.error(`  ${style.red(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = 1;
  });
}
