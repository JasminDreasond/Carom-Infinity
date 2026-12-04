import fs from 'node:fs';
import path from 'node:path';

const CONFIG_FILE_NAME = 'ricochet.config.json';

/**
 * @typedef {object} BuildConfig
 * @property {string} root Absolute project root.
 * @property {string} assetsDir Absolute path to the extracted "assets" folder.
 * @property {string} gameDir Absolute path to the extracted "game" folder.
 * @property {string} outDir Absolute path to the output directory.
 * @property {string | null} configFile Absolute path to the config file, if one was loaded.
 */

/**
 * @param {string} root
 * @returns {Record<string, unknown>}
 * @throws {TypeError} When the config file exists but is not a JSON object.
 */
function loadConfigFile(root) {
  const candidate = path.join(root, CONFIG_FILE_NAME);
  if (!fs.existsSync(candidate)) return {};

  const raw = fs.readFileSync(candidate, 'utf8');
  const parsed = JSON.parse(raw);

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError(`Invalid config file "${candidate}": expected a JSON object.`);
  }

  return parsed;
}

/**
 * @param {import('./cli.js').CliOptions} cli
 * @returns {BuildConfig}
 */
export function resolveConfig(cli) {
  const root = path.resolve(cli.root ?? process.env.RI_ROOT ?? process.cwd());
  const fileConfig = loadConfigFile(root);
  const configFile = fs.existsSync(path.join(root, CONFIG_FILE_NAME))
    ? path.join(root, CONFIG_FILE_NAME)
    : null;

  return {
    root,
    assetsDir: path.resolve(
      root,
      cli.assets ?? process.env.RI_ASSETS ?? String(fileConfig.assets ?? 'extracted/assets'),
    ),
    gameDir: path.resolve(
      root,
      cli.game ?? process.env.RI_GAME ?? String(fileConfig.game ?? 'extracted/game'),
    ),
    outDir: path.resolve(
      root,
      cli.out ?? process.env.RI_OUT ?? String(fileConfig.out ?? 'public/assets'),
    ),
    configFile,
  };
}

/**
 * @param {BuildConfig} config
 * @returns {void}
 * @throws {Error} When the assets directory is missing or not a directory.
 */
export function assertConfig(config) {
  const stats = fs.existsSync(config.assetsDir) ? fs.statSync(config.assetsDir) : null;

  if (stats === null || !stats.isDirectory()) {
    throw new Error(
      `Assets directory not found: ${config.assetsDir}\n` +
        `Pass --assets <path>, set RI_ASSETS, or create ${CONFIG_FILE_NAME}.`,
    );
  }

  if (!fs.existsSync(config.gameDir)) {
    console.warn(`[config] Warning: game directory not found (${config.gameDir}).`);
    console.warn('[config] "Rounds/Examples.RicochetI" will be skipped.');
  }
}