import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { getStoredCatalogUrl, parseData2CatalogUrl } from '#builders/catalog/store.js';
import { readProjectCatalogUrl, readStoredCatalogUrl } from '#builders/utils/app-config.js';

export {
  APP_IDENTIFIER,
  appDataDir,
  catalogConfigPath,
  projectCatalogConfigPath,
  readData2CatalogUrl,
  readProjectCatalogUrl,
  readStoredCatalogUrl,
  storeCatalogUrlFromData2,
  writeProjectCatalogUrl,
  writeStoredCatalogUrl,
} from '#builders/utils/app-config.js';
export { parseData2CatalogUrl };

const CONFIG_FILE_NAME = 'ricochet.config.json';

/** Default file name of the production archive. */
const DEFAULT_ARCHIVE_NAME = 'r-dump.dat';

/**
 * Hidden folder that holds the build artefacts and caches at the project root.
 *
 * Production builds write `dump/` and `extracted/` below it so the repository
 * root stays clean.
 */
export const CAROM_DIR = '.carominfinity';

/** Folder used for persistent caches (catalog session, ...). */
export const CAROM_CACHE_DIR = join(CAROM_DIR, 'cache');

/**
 * Mode the build runs in.
 *
 * @typedef {'production' | 'development'} BuildMode
 */

/**
 * Fully resolved build configuration.
 *
 * @typedef {object} BuildConfig
 * @property {string} root Absolute project root.
 * @property {BuildMode} mode Whether the build runs in production or development.
 * @property {boolean} isProduction Shorthand for `mode === 'production'`.
 * @property {string} gameDir Absolute path to the game install folder.
 * @property {string} extractedDir Absolute path where the game gets unpacked.
 * @property {string} assetsDir Absolute path to the extracted "assets" folder.
 * @property {string} gameOutDir Absolute path to the copied game install folder.
 * @property {string} dumpDir Absolute path to the `dump` folder.
 * @property {string} outDir Absolute path to the output directory.
 * @property {string} dataDir Absolute path to the JSON manifest output directory.
 * @property {string} archiveFile Absolute path of the production ZIP archive.
 * @property {boolean} shouldExtract Whether the game still needs to be unpacked.
 * @property {boolean} skipMovies Whether the SWF reels should be skipped.
 * @property {boolean} clean Whether `extracted/` is deleted once the build ends.
 * @property {string | null} configFile Absolute path to the config file, if one was loaded.
 */

/**
 * Reads `ricochet.config.json` from the project root.
 *
 * @param {string} root Project root that contains the config file.
 * @returns {Record<string, unknown>} Parsed config, or an empty object.
 * @throws {TypeError} When the config file exists but is not a JSON object.
 */
function loadConfigFile(root) {
  const candidate = join(root, CONFIG_FILE_NAME);
  if (!existsSync(candidate)) return {};

  const raw = readFileSync(candidate, 'utf8');
  const parsed = JSON.parse(raw);

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError(`Invalid config file "${candidate}": expected a JSON object.`);
  }

  return parsed;
}

/**
 * Returns the first non-empty string, or `undefined`.
 *
 * @param {...unknown} values Candidate values, in priority order.
 * @returns {string | undefined} First non-empty string, if any.
 */
function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return undefined;
}

/**
 * Returns the first boolean, or `undefined`.
 *
 * @param {...unknown} values Candidate values, in priority order.
 * @returns {boolean | undefined} First boolean, if any.
 */
function firstBoolean(...values) {
  for (const value of values) {
    if (typeof value === 'boolean') return value;
  }
  return undefined;
}

/**
 * Parses a boolean environment variable. Anything but an explicit false-ish
 * value is treated as `true`; an empty value means "not set".
 *
 * @param {string | undefined} value Raw environment value.
 * @returns {boolean | undefined} Parsed flag, or `undefined` when unset.
 */
function parseBooleanEnv(value) {
  if (value === undefined) return undefined;

  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) return undefined;

  return !['0', 'false', 'no', 'off'].includes(normalized);
}

/**
 * Normalises a raw mode string into a known build mode.
 *
 * @param {unknown} value Raw mode value.
 * @returns {BuildMode | undefined} Known mode, or `undefined` when unrecognised.
 */
function parseMode(value) {
  if (typeof value !== 'string') return undefined;

  const normalized = value.trim().toLowerCase();
  if (normalized === 'production' || normalized === 'prod') return 'production';
  if (normalized === 'development' || normalized === 'dev') return 'development';

  return undefined;
}

/**
 * Resolves the project root, honouring `--root` and `RI_ROOT`.
 *
 * @param {{ root?: string }} cli Parsed CLI options.
 * @returns {string} Absolute project root.
 */
export function resolveRoot(cli) {
  return resolve(cli.root ?? process.env.RI_ROOT ?? process.cwd());
}

/**
 * Resolves the game install folder from the environment or the config file.
 *
 * @param {string} root Project root, as returned by {@link resolveRoot}.
 * @returns {string | null} `null` when neither source defines one.
 */
export function resolveGameDir(root) {
  const fileConfig = loadConfigFile(root);
  const game = firstString(process.env.RI_GAME, fileConfig.game);

  return game === undefined ? null : resolve(root, game);
}

/**
 * Resolves the level catalog URL (`catalog_url`).
 *
 * Precedence: `--url` > `RI_CATALOG_URL` > `catalog_url` in the config file >
 * `.carominfinity/catalog.json` > app data `catalog.json` > in-memory value.
 *
 * @param {string} root Project root, as returned by {@link resolveRoot}.
 * @param {string} [override] Value of `--url`, when given.
 * @returns {string | null} `null` when no source defines one.
 */
export function resolveCatalogUrl(root, override) {
  const fileConfig = loadConfigFile(root);
  const url = firstString(
    override,
    process.env.RI_CATALOG_URL,
    fileConfig.catalog_url,
    readProjectCatalogUrl(root),
    readStoredCatalogUrl(),
    getStoredCatalogUrl(),
  );

  return url === undefined ? null : url.trim();
}

/**
 * Resolves the whole build configuration.
 *
 * @param {import('#builders/cli.js').CliOptions} cli Parsed command line options.
 * @returns {BuildConfig} Configuration used by the whole build.
 */
export function resolveConfig(cli) {
  const root = resolveRoot(cli);
  const fileConfig = loadConfigFile(root);
  const configFile = existsSync(join(root, CONFIG_FILE_NAME)) ? join(root, CONFIG_FILE_NAME) : null;

  // Production is the default: the CLI only keeps the `dump/` folder around when
  // it is explicitly asked to run in development mode.
  const mode =
    parseMode(cli.mode) ??
    parseMode(process.env.RI_MODE) ??
    parseMode(process.env.NODE_ENV) ??
    parseMode(fileConfig.mode) ??
    'production';
  const isProduction = mode === 'production';

  const gameDir = resolve(
    root,
    firstString(cli.game, process.env.RI_GAME, fileConfig.game) ?? 'game',
  );

  const defaultExtracted = isProduction ? join(CAROM_DIR, 'extracted') : 'extracted';
  const defaultDump = isProduction ? join(CAROM_DIR, 'dump') : 'dump';

  const extractedDir = resolve(
    root,
    firstString(cli.extracted, process.env.RI_EXTRACTED, fileConfig.extracted) ?? defaultExtracted,
  );

  const dumpDir = resolve(
    root,
    firstString(cli.dump, process.env.RI_DUMP, fileConfig.dump) ?? defaultDump,
  );

  const explicitAssets = firstString(cli.assets, process.env.RI_ASSETS, fileConfig.assets);
  const assetsDir = resolve(root, explicitAssets ?? join(extractedDir, 'assets'));
  const outDir = resolve(
    root,
    firstString(cli.out, process.env.RI_OUT, fileConfig.out) ?? join(dumpDir, 'assets'),
  );
  const dataDir = resolve(
    root,
    firstString(cli.data, process.env.RI_DATA, fileConfig.data) ?? join(dumpDir, 'data'),
  );

  const archiveFile = resolve(
    root,
    firstString(cli.zip, process.env.RI_ZIP, fileConfig.zip) ?? DEFAULT_ARCHIVE_NAME,
  );

  return {
    root,
    mode,
    isProduction,
    gameDir,
    extractedDir,
    assetsDir,
    gameOutDir: join(extractedDir, 'game'),
    dumpDir,
    outDir,
    dataDir,
    archiveFile,
    shouldExtract: explicitAssets === undefined,
    skipMovies: cli.skipMovies === true,
    // Production always cleans up after itself, so the scratch folder is removed
    // even when the caller asked to keep it.
    clean:
      isProduction ||
      (firstBoolean(cli.clean, parseBooleanEnv(process.env.RI_CLEAN), fileConfig.clean) ?? true),
    configFile,
  };
}

/**
 * Fails when the configuration cannot be used.
 *
 * @param {BuildConfig} config Resolved build configuration.
 * @returns {void}
 * @throws {Error} When the game directory is missing or not a directory.
 */
export function assertConfig(config) {
  if (!config.shouldExtract) {
    if (!existsSync(config.assetsDir)) {
      throw new Error(`Assets directory not found: ${config.assetsDir}`);
    }
    return;
  }

  const stats = existsSync(config.gameDir) ? statSync(config.gameDir) : null;

  if (stats === null || !stats.isDirectory()) {
    throw new Error(
      `Game directory not found: ${config.gameDir}\n` +
        `Pass --game <path>, set RI_GAME, or create ${CONFIG_FILE_NAME}.\n` +
        'You must own a legitimately obtained copy of Ricochet Infinity; no game files are bundled.',
    );
  }
}
