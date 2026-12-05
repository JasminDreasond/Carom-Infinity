import { parseArgs } from 'node:util';

export const USAGE = `Carom Infinity — Asset & Level Compiler

Usage:
  node src/index.js [options]

Options:
  --game <path>       Path to the game install folder.
  --extracted <path>  Where to unpack data.dat (default: <root>/extracted).
  --assets <path>     Path to an already extracted "assets" folder.
  --out <path>        Output directory (default: <root>/public/assets).
  --root <path>       Project root (default: current working directory).
  --only <list>       Comma-separated builders to run. Default: all.
  --force             Re-extract data.dat even when a cache exists.
  --list              Print available builder names and exit.
  -h, --help          Show this help.

Environment:
  RI_ROOT, RI_GAME, RI_EXTRACTED, RI_ASSETS, RI_OUT

Precedence: CLI > environment > ricochet.config.json > defaults.

Legal:
  This tool ships NO game assets. You must own an original copy of
  Ricochet Infinity; every file it produces is generated locally from your
  own installation and must not be redistributed.`;

export const LEGAL_NOTICE = `Carom Infinity does not include, host or distribute any Ricochet Infinity
asset. You must own an original copy of the game. All output is generated
locally from your own installation — do not redistribute it.`;

/**
 * @typedef {object} CliOptions
 * @property {string | undefined} root
 * @property {string | undefined} game
 * @property {string | undefined} extracted
 * @property {string | undefined} assets
 * @property {string | undefined} out
 * @property {string | undefined} only
 * @property {boolean} force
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
        game: { type: 'string' },
        extracted: { type: 'string' },
        assets: { type: 'string' },
        out: { type: 'string' },
        only: { type: 'string' },
        force: { type: 'boolean', default: false },
        list: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });

    return {
      root: values.root,
      game: values.game,
      extracted: values.extracted,
      assets: values.assets,
      out: values.out,
      only: values.only,
      force: values.force,
      list: values.list,
      help: values.help,
    };
  } catch (error) {
    throw new Error(`${error.message}\n\n${USAGE}`);
  }
}
