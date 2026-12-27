/**
 * The build pipeline, in the window.
 *
 * The desktop window prefers to spawn the CLI (`build_dump` in
 * `src-tauri/src/lib.rs`), because Node has the whole file system and `sharp`.
 * When Node is not installed the window falls back to this module: the game
 * folder is mounted in the virtual file system (backed by OPFS), the same
 * `pipeline.js` runs with the Node built-ins polyfilled by Vite, and the
 * resulting archive is handed back to be saved.
 *
 * @module builders/browser
 */

import { buildProject } from '#builders/pipeline.js';
import { mountFile, readFile, resetVfs } from '#builders/browser/vfs.js';

/** Folder the game installation is mounted under. */
const GAME_ROOT = '/game';

/**
 * Root-level files smaller than this are fetched eagerly, because the licence
 * gate reads them synchronously.
 */
const EAGER_LIMIT = 2 * 1024 * 1024;

/**
 * One file of the game folder, as listed by the desktop window.
 *
 * @typedef {object} GameFile
 * @property {string} path Path relative to the game folder, POSIX style.
 * @property {number} [size] Size in bytes, when known.
 */

/**
 * Captures everything the builder logs and forwards it to the panel.
 *
 * `TinyDebugger` resolves `console[level]` on every call, so replacing the
 * methods is enough to stream the build output to the console of the panel.
 *
 * @param {(line: string, error: boolean) => void} log Sink.
 * @returns {() => void} Restores the original console.
 */
function captureConsole(log) {
  const methods = /** @type {const} */ (['log', 'info', 'warn', 'error', 'debug']);
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const original = {};
  let emitting = false;

  for (const method of methods) {
    original[method] = console[method].bind(console);

    console[method] = (...args) => {
      original[method](...args);

      // A consumer is allowed to log from its own `log` callback (the desktop
      // panel does exactly that). Re-entering here would recurse until the
      // stack overflows, so only forward the outermost console call.
      if (emitting) return;

      emitting = true;

      try {
        const text = args
          .map((arg) => (typeof arg === 'string' ? arg : String(arg)))
          .join(' ')
          .replace(/\u001b\[[0-9;]*m/g, '');

        for (const line of text.split(/\r?\n/)) {
          log(line, method === 'error');
        }
      } finally {
        emitting = false;
      }
    };
  }

  return () => {
    for (const method of methods) {
      console[method] = original[method];
    }
  };
}

/**
 * Builds `r-dump.dat` in memory.
 *
 * @param {object} options Build options.
 * @param {GameFile[]} options.files Files of the game folder.
 * @param {(path: string) => Promise<Uint8Array>} options.read Reads one file.
 * @param {(line: string, error: boolean) => void} [options.log] Receives every line.
 * @returns {Promise<Uint8Array>} The archive.
 */
export async function buildDumpInBrowser({ files, read, log = () => {} }) {
  // Dedicated mount: the build owns `/extracted`, `/dump` and `/r-dump.dat`,
  // so it must not share the Developer CLI workspace or its delete guard.
  resetVfs({ mount: '/carom-browser-build' });

  /** @type {string[]} */
  const eager = [];

  for (const file of files) {
    const relative = file.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const target = `${GAME_ROOT}/${relative}`;

    mountFile(target, {
      size: file.size ?? 0,
      loader: () => read(relative),
    });

    if (!relative.includes('/') && (file.size ?? 0) <= EAGER_LIMIT) {
      eager.push(target);
    }
  }

  // The licence gate reads a handful of small files next to the executable
  // synchronously; load them before the pipeline starts.
  for (const target of eager) {
    await readFile(target);
  }

  /** @type {import('#builders/config.js').BuildConfig} */
  const config = {
    root: '/',
    mode: 'production',
    isProduction: true,
    gameDir: GAME_ROOT,
    extractedDir: '/extracted',
    assetsDir: '/extracted/assets',
    gameOutDir: '/extracted/game',
    dumpDir: '/dump',
    outDir: '/dump/assets',
    dataDir: '/dump/data',
    archiveFile: '/r-dump.dat',
    shouldExtract: true,
    skipMovies: true,
    clean: true,
    configFile: null,
  };

  const restore = captureConsole(log);

  try {
    await buildProject(config, { persistCatalogUrl: false, folderOnlyLicense: true });
  } finally {
    restore();
  }

  return /** @type {Uint8Array} */ (await readFile('/r-dump.dat'));
}
