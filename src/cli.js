import { parseArgs } from 'node:util';

export const USAGE = `Carom Infinity — Asset & Level Compiler

Usage:
  node src/index.js [options]

Options:
  --assets <path>   Path to the extracted "assets" folder.
  --game <path>     Path to the extracted "game" folder.
  --out <path>      Output directory (default: <root>/public/assets).
  --root <path>     Project root (default: current working directory).
  --only <list>     Comma-separated builders to run. Default: all.
  --list            Print available builder names and exit.
  -h, --help        Show this help.

Environment:
  RI_ROOT, RI_ASSETS, RI_GAME, RI_OUT

Precedence: CLI > environment > ricochet.config.json > defaults.`;

/**
 * @typedef {object} CliOptions
 * @property {string | undefined} root
 * @property {string | undefined} assets
 * @property {string | undefined} game
 * @property {string | undefined} out
 * @property {string | undefined} only
 * @property {boolean} list
 * @property {boolean} help
 */

/**
 * @param {string[]} argv
 * @returns {CliOptions}
 * @throws {Error} When an unknown flag is provided.
 */
export function parseCli(argv) {
  try {
    const { values } = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        root: { type: 'string' },
        assets: { type: 'string' },
        game: { type: 'string' },
        out: { type: 'string' },
        only: { type: 'string' },
        list: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });

    return {
      root: values.root,
      assets: values.assets,
      game: values.game,
      out: values.out,
      only: values.only,
      list: values.list,
      help: values.help,
    };
  } catch (error) {
    throw new Error(`${error.message}\n\n${USAGE}`);
  }
}