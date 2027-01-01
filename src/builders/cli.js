import { parseArgs as nodeParseArgs } from 'node:util';

import { parseArgs as fallbackParseArgs } from '#builders/browser/parse-args.js';

// `util.parseArgs` only exists in Node 18.3+, and the browser polyfill does
// not have it at all. The fallback implements the same subset the CLI uses.
const parseArgs = nodeParseArgs ?? fallbackParseArgs;

export const USAGE = `Carom Infinity — Asset & Level Extractor

Usage:
  carom-infinity-builder [build] [options]
  carom-infinity-builder mods list [dir] [options]
  carom-infinity-builder mods extract <file.red> [options]
  carom-infinity-builder mods pack <dir> [options]
  carom-infinity-builder mods check <file.red...> [options]
  carom-infinity-builder scc <file-or-dir> [options]
  carom-infinity-builder stats decode <file.dat> [options]
  carom-infinity-builder stats encode <file.json> [options]
  carom-infinity-builder levelsets decode <file.dat> [options]
  carom-infinity-builder levelsets encode <file.json> [options]
  carom-infinity-builder ricochet decode <file> [options]
  carom-infinity-builder ricochet encode <file.json> [options]
  carom-infinity-builder levels list <file> [options]
  carom-infinity-builder levels show <file> <level> [options]
  carom-infinity-builder levels metadata <file> [--set key=value] [options]
  carom-infinity-builder levels edit <file> <level> --set key=value [options]
  carom-infinity-builder levels add <file> [--name <name>] [options]
  carom-infinity-builder levels remove <file> <level> [options]
  carom-infinity-builder levels thumbnail <file> [level] [options]
  carom-infinity-builder levels set-thumbnail <file> <level> <image> [options]
  carom-infinity-builder catalog <command> [options]

Commands:
  build                 Build the game into web-ready assets (default).
  mods list [dir]       List the .red mods in a folder.
                        Defaults to the configured game folder.
  mods extract <file>   Unpack a .red mod into a folder.
  mods pack <dir>       Repack a folder into a .red mod.
  mods check <file...>  Type-check the documents of one or more .red mods.
  scc <file-or-dir>     Decode vssver2.scc source-control index files.
  stats decode <file>   Convert a Stats.dat profile into JSON.
  stats encode <file>   Convert a JSON profile back into Stats.dat.
  levelsets decode <f>  Convert a Levelsets.dat cache into JSON.
  levelsets encode <f>  Convert a JSON cache back into Levelsets.dat.
  ricochet decode <f>   Convert a .RicochetI/.Ricochet/.RicochetLW file into JSON.
  ricochet encode <f>   Convert a JSON level file back into .RicochetI.
  levels list <f>       List the levels in a level file.
  levels show <f> <l>   Print every field of one level as JSON.
  levels metadata <f>   Read or edit the level pack metadata.
  levels edit <f> <l>   Edit fields of one level.
  levels add <f>        Add a level to a level pack.
  levels remove <f> <l> Remove one level from a level pack.
  levels thumbnail <f>  Extract one thumbnail or every thumbnail from a level file.
  levels set-thumbnail  Replace the thumbnail of one level in a level file.
  catalog <command>     Talk to the level server (see "Catalog options").
                        fetch|list|show|download|image|submit|rate|session|
                        validate|schema|decode|encode

Build options:
  --game <path>       Path to the game install folder.
  --extracted <path>  Where to unpack the game (default: <root>/extracted).
  --assets <path>     Path to an already extracted "assets" folder.
  --dump <path>       Dump folder (default: <root>/dump).
  --out <path>        Output directory (default: <dump>/assets).
  --data <path>       JSON manifest directory (default: <dump>/data).
  --zip <path>        Production archive (default: <root>/r-dump.dat).
  --only <list>       Comma-separated builders to run. Default: all.
  --mode <name>       "production" (default) or "development".
  --production        Shorthand for --mode production (default).
  --development       Shorthand for --mode development (keeps dump/ on disk).
  --skip-movies       Create an empty movies/ folder instead of converting the
                      SWF reels (much faster, no ffmpeg needed).
  --clean             Delete the extracted/ folder when the build finishes.
  --no-clean          Keep the extracted/ folder after the build.
  --app-data          Store the Catalog URL in the app data folder (desktop window).
  --no-color          Disable ANSI colors in the console output.
  --list              Print available builder names and exit.

Mod options:
  -o, --out <path>    Output file or directory.
  --compression <m>   "stored" (default) or "deflate" when packing.
  --editable          Write every Reflexive document as "<name>.<ext>.json" on
                      extract and rebuild it on pack. No manifest is written.
  --force             Overwrite the output when it already exists.
  --json              Print machine-readable JSON.

SCC options:
  -o, --out <path>    Write the decoded JSON here instead of stdout.
  --json              Print machine-readable JSON (no banner).

Stats options:
  -o, --out <path>    Output file (default: stdout for decode, <name>.dat for
                      encode).

Levelsets options:
  -o, --out <path>    Output file (default: stdout for decode, <name>.dat for
                      encode).

Ricochet options:
  -o, --out <path>    Output file (default: stdout for decode, <name>.RicochetI
                      for encode).
  --no-compress       Write plain text instead of a compressed container.

Levels options:
  -o, --out <path>    Output file or directory (default: current folder).
  --set key=value     Set a field (repeatable; JSON values are parsed).
  --unset key         Delete a field (repeatable).
  --name <name>       Name for "levels add".
  --author <name>     Author for "levels add".
  --background <path> Background for "levels add".
  --from <level>      Clone an existing level as the base for "levels add".
  --index <n>         Insertion index for "levels add".
  --json              Print machine-readable JSON.

Catalog options:
  --url <url>         Catalog URL (default: catalog_url from the config file).
  -o, --out <path>    Output file or directory.
  --query <text>      Filter the list by name, author or tag.
  --limit <n>         Maximum number of entries to print.
  --timeout <ms>      Per-request timeout (default: 30000).
  --date <expr>       Publication-date filter (see below).
  --from <date>       Published on or after <date>.
  --to <date>         Published on or before <date>.
  --after <date>      Published after <date>.
  --before <date>     Published before <date>.
  --on <date>         Published on <date> (a day, a month or a year).
  --year <n>          Published in year <n>.
  --month <n>         Published in month <n> (1-12).
  --day <n>           Published on day <n> of the month.
  --force             Re-download the catalog instead of using the cache.
  --json              Print machine-readable JSON instead of a table.
  --strict            Treat schema warnings as errors (validate/fetch).

  <date> is YYYY, YYYY-MM or YYYY-MM-DD. <expr> also accepts ranges
  (2020..2021, 2020-05..2020-06), open ends (2020-05-01.., ..2020-12-31),
  comparisons (>=2020-05, <2021) and a comma-separated union (2020,2022).

Catalog sub-commands:
  fetch               Download the catalog and refresh the cached session.
  list [query]        List the level sets of the catalog.
  show <id|name>      Print every column of one level set.
  download <id...>    Download one or more level sets.
  image <id|name>     Print the absolute URL of a thumbnail.
  submit <file>       Upload a level set through the Submit URL form.
  rate <file>         Upload player ratings through the Rate URL form.
  session             Print the cached header fields.
  validate [file]     Validate the cache (or a file) against the schema.
  schema              Print the catalog schema as JSON.
  decode <file>       Convert a catalog document into JSON.
  encode <file>       Convert a JSON catalog back into the wire format.

Global options:
  --root <path>       Project root (default: current working directory).
  -h, --help          Show this help.

Environment:
  RI_ROOT, RI_GAME, RI_EXTRACTED, RI_ASSETS, RI_DUMP, RI_OUT, RI_DATA,
  RI_ZIP, RI_MODE, RI_CLEAN

Precedence: CLI > environment > ricochet.config.json > defaults.

Legal:
  This tool ships NO game assets. You must own a legitimately obtained copy of
  Ricochet Infinity; every file it produces is generated locally from your own
  installation and must not be redistributed. See NOTICE.md.`;

const USAGE_HINT = 'Run with --help to see the available options.';

export const LEGAL_NOTICE = `Carom Infinity does not include, host or distribute any Ricochet Infinity
asset. You must own a legitimately obtained copy of the game. All output is
generated locally from your own installation — do not redistribute it.`;

/**
 * Options accepted by every sub-command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const SHARED_OPTIONS = {
  root: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
};

/**
 * Options accepted by the build command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const BUILD_OPTIONS = {
  ...SHARED_OPTIONS,
  game: { type: 'string' },
  extracted: { type: 'string' },
  assets: { type: 'string' },
  dump: { type: 'string' },
  out: { type: 'string' },
  data: { type: 'string' },
  zip: { type: 'string' },
  only: { type: 'string' },
  mode: { type: 'string' },
  production: { type: 'boolean' },
  development: { type: 'boolean' },
  'skip-movies': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  clean: { type: 'boolean' },
  'no-clean': { type: 'boolean' },
  'app-data': { type: 'boolean', default: false },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  list: { type: 'boolean', default: false },
};

/**
 * Options accepted by the mods command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const MODS_OPTIONS = {
  ...SHARED_OPTIONS,
  out: { type: 'string', short: 'o' },
  compression: { type: 'string' },
  editable: { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  json: { type: 'boolean', default: false },
};

/**
 * Options accepted by the scc command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const SCC_OPTIONS = {
  ...SHARED_OPTIONS,
  out: { type: 'string', short: 'o' },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  json: { type: 'boolean', default: false },
};

/**
 * Options accepted by the stats command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const STATS_OPTIONS = {
  ...SHARED_OPTIONS,
  out: { type: 'string', short: 'o' },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
};

/**
 * Options accepted by the ricochet command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const RICOCHET_OPTIONS = {
  ...SHARED_OPTIONS,
  out: { type: 'string', short: 'o' },
  compress: { type: 'boolean' },
  'no-compress': { type: 'boolean' },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
};

/**
 * Options accepted by the levels command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const LEVELS_OPTIONS = {
  ...SHARED_OPTIONS,
  out: { type: 'string', short: 'o' },
  set: { type: 'string', multiple: true },
  unset: { type: 'string', multiple: true },
  name: { type: 'string' },
  author: { type: 'string' },
  background: { type: 'string' },
  from: { type: 'string' },
  index: { type: 'string' },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  json: { type: 'boolean', default: false },
};

/** Sub-commands accepted by `catalog`. */
const CATALOG_ACTIONS = [
  'fetch',
  'list',
  'show',
  'download',
  'image',
  'submit',
  'rate',
  'session',
  'validate',
  'schema',
  'decode',
  'encode',
];

/**
 * Options accepted by the catalog command.
 *
 * @satisfies {import('util').ParseArgsOptionsConfig}
 */
const CATALOG_OPTIONS = {
  ...SHARED_OPTIONS,
  url: { type: 'string' },
  out: { type: 'string', short: 'o' },
  query: { type: 'string' },
  limit: { type: 'string' },
  timeout: { type: 'string' },
  date: { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  after: { type: 'string' },
  before: { type: 'string' },
  on: { type: 'string' },
  year: { type: 'string' },
  month: { type: 'string' },
  day: { type: 'string' },
  force: { type: 'boolean', default: false },
  strict: { type: 'boolean', default: false },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  json: { type: 'boolean', default: false },
};

/**
 * The parsed command line.
 *
 * @typedef {object} CliOptions
 * @property {'build' | 'mods' | 'scc' | 'stats' | 'levelsets' | 'ricochet' | 'levels' | 'catalog'} command
 * @property {string} [action] Mods/stats/catalog sub-command.
 * @property {string[]} positionals
 * @property {string | undefined} root
 * @property {string | undefined} game
 * @property {string | undefined} extracted
 * @property {string | undefined} assets
 * @property {string | undefined} dump
 * @property {string | undefined} out
 * @property {string | undefined} data
 * @property {string | undefined} zip
 * @property {string | undefined} mode
 * @property {string | undefined} only
 * @property {boolean} skipMovies
 * @property {string | undefined} compression
 * @property {boolean} editable
 * @property {boolean} force
 * @property {boolean | undefined} clean
 * @property {boolean} [appData] Store the catalog URL in the app data folder.
 * @property {boolean | undefined} color
 * @property {boolean} json
 * @property {boolean} [compress]
 * @property {boolean} list
 * @property {boolean} help
 * @property {string | undefined} [catalogUrl] Catalog URL (`--url`).
 * @property {string | undefined} [query] Free-text filter for `catalog list`.
 * @property {number | undefined} [limit] Maximum number of rows to print.
 * @property {number | undefined} [timeout] Per-request timeout in milliseconds.
 * @property {string | undefined} [date] Publication-date expression (`--date`).
 * @property {string | undefined} [from] First publication day, inclusive (`--from`).
 * @property {string | undefined} [to] Last publication day, inclusive (`--to`).
 * @property {string | undefined} [after] First publication day, exclusive (`--after`).
 * @property {string | undefined} [before] Last publication day, exclusive (`--before`).
 * @property {string | undefined} [on] Publication day, month or year (`--on`).
 * @property {string | undefined} [year] Publication year (`--year`).
 * @property {string | undefined} [month] Publication month, 1-12 (`--month`).
 * @property {string | undefined} [day] Publication day of the month (`--day`).
 * @property {boolean} [strict] Treat catalog schema warnings as errors.
 * @property {string[]} [set] Repeated `key=value` patches for `levels`.
 * @property {string[]} [unset] Repeated keys to delete for `levels`.
 * @property {string} [name] Level name for `levels add`.
 * @property {string} [author] Level author for `levels add`.
 * @property {string} [background] Level background for `levels add`.
 * @property {number} [index] Insertion index for `levels add`.
 */

/**
 * Resolves the requested build mode from the CLI flags.
 *
 * `--development` wins over `--production`, which wins over `--mode <name>`.
 * Returns `undefined` when no flag was given so the config layer can fall back
 * to the environment, the config file and finally the production default.
 *
 * @param {{ mode?: string; development?: boolean; production?: boolean }} values Raw flags.
 * @returns {string | undefined} The resolved mode, if any.
 */
function resolveMode(values) {
  if (values.development === true) return 'development';
  if (values.production === true) return 'production';
  return values.mode;
}

/**
 * Parses the command line into a {@link CliOptions}.
 *
 * @param {string[]} argv Raw arguments, without `node` and the script name.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the command line is invalid.
 */
export function parseCli(argv) {
  const command = ['mods', 'scc', 'stats', 'levelsets', 'ricochet', 'levels', 'catalog'].includes(
    argv[0],
  )
    ? argv[0]
    : 'build';
  const rest = command === 'build' ? argv : argv.slice(1);

  try {
    if (command === 'mods') return parseMods(rest);
    if (command === 'scc') return parseSccCommand(rest);
    if (command === 'stats') return parseStatsCommand(rest);
    if (command === 'levelsets') return parseLevelsetsCommand(rest);
    if (command === 'ricochet') return parseRicochetCommand(rest);
    if (command === 'levels') return parseLevelsCommand(rest);
    if (command === 'catalog') return parseCatalogCommand(rest);

    const { values } = parseArgs({
      args: rest,
      allowPositionals: false,
      strict: true,
      options: BUILD_OPTIONS,
    });

    return {
      command: 'build',
      positionals: [],
      root: values.root,
      game: values.game,
      extracted: values.extracted,
      assets: values.assets,
      dump: values.dump,
      out: values.out,
      data: values.data,
      zip: values.zip,
      mode: resolveMode(values),
      only: values.only,
      skipMovies: values['skip-movies'] === true,
      compression: undefined,
      editable: false,
      force: values.force,
      clean: values['no-clean'] === true ? false : values.clean,
      appData: values['app-data'] === true,
      color: values['no-color'] === true ? false : values.color,
      json: false,
      list: values.list,
      help: values.help,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\n${USAGE_HINT}`);
  }
}

/**
 * Parses the `mods` sub-command.
 *
 * @param {string[]} argv Arguments after `mods`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the mods sub-command is missing or invalid.
 */
function parseMods(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error(`mods requires a sub-command: list, extract, pack or check.`);
  }

  if (!['list', 'extract', 'pack', 'check'].includes(action)) {
    throw new Error(`Unknown mods sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: MODS_OPTIONS,
  });

  return {
    command: 'mods',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: values.compression,
    editable: values.editable === true,
    force: values.force,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: values.json,
    list: false,
    help: values.help,
  };
}

/**
 * Parses the `scc` command.
 *
 * @param {string[]} argv Arguments after `scc`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the scc command is missing its path argument.
 */
function parseSccCommand(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: SCC_OPTIONS,
  });

  if (positionals.length === 0) {
    throw new Error(`scc requires the path to a .scc file or folder.`);
  }

  return {
    command: 'scc',
    action: undefined,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: false,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: values.json,
    list: false,
    help: values.help,
  };
}

/**
 * Parses the `stats` sub-command.
 *
 * @param {string[]} argv Arguments after `stats`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the stats sub-command is missing or invalid.
 */
function parseStatsCommand(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error(`stats requires a sub-command: decode or encode.`);
  }

  if (!['decode', 'encode'].includes(action)) {
    throw new Error(`Unknown stats sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: STATS_OPTIONS,
  });

  if (positionals.length === 0) {
    throw new Error(`stats ${action} requires the path to a file.`);
  }

  return {
    command: 'stats',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: false,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: false,
    list: false,
    help: values.help,
  };
}

/**
 * Parses the `levelsets` sub-command.
 *
 * @param {string[]} argv Arguments after `levelsets`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the levelsets sub-command is missing or invalid.
 */
function parseLevelsetsCommand(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error(`levelsets requires a sub-command: decode or encode.`);
  }

  if (!['decode', 'encode'].includes(action)) {
    throw new Error(`Unknown levelsets sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: STATS_OPTIONS,
  });

  if (positionals.length === 0) {
    throw new Error(`levelsets ${action} requires the path to a file.`);
  }

  return {
    command: 'levelsets',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: false,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: false,
    list: false,
    help: values.help,
  };
}

/**
 * Parses the `ricochet` sub-command.
 *
 * @param {string[]} argv Arguments after `ricochet`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the ricochet sub-command is missing or invalid.
 */
function parseRicochetCommand(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error(`ricochet requires a sub-command: decode or encode.`);
  }

  if (!['decode', 'encode'].includes(action)) {
    throw new Error(`Unknown ricochet sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: RICOCHET_OPTIONS,
  });

  if (positionals.length === 0) {
    throw new Error(`ricochet ${action} requires the path to a file.`);
  }

  return {
    command: 'ricochet',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: false,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: false,
    compress: values['no-compress'] === true ? false : values.compress,
    list: false,
    help: values.help,
  };
}

/**
 * Parses the `levels` sub-command.
 *
 * @param {string[]} argv Arguments after `levels`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the levels sub-command is missing or invalid.
 */
function parseLevelsCommand(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error('levels requires a sub-command: list, thumbnail, extract or set-thumbnail.');
  }

  const actions = [
    'list',
    'info',
    'show',
    'get',
    'metadata',
    'set-metadata',
    'edit',
    'set',
    'add',
    'remove',
    'delete',
    'rm',
    'thumbnail',
    'thumbnails',
    'extract',
    'set-thumbnail',
    'update-thumbnail',
  ];

  if (!actions.includes(action)) {
    throw new Error(`Unknown levels sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: LEVELS_OPTIONS,
  });

  if (positionals.length === 0) {
    throw new Error(`levels ${action} requires the path to a file.`);
  }

  return {
    command: 'levels',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: false,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: values.json === true,
    list: false,
    help: values.help,
    set: Array.isArray(values.set) ? values.set : [],
    unset: Array.isArray(values.unset) ? values.unset : [],
    name: values.name,
    author: values.author,
    background: values.background,
    from: values.from,
    index: values.index === undefined ? undefined : Number.parseInt(values.index, 10),
  };
}

/**
 * Parses the `catalog` sub-command.
 *
 * @param {string[]} argv Arguments after `catalog`.
 * @returns {CliOptions} The parsed options.
 * @throws {Error} When the catalog sub-command is missing or invalid.
 */
function parseCatalogCommand(argv) {
  const action = argv[0];

  if (action === undefined || action.startsWith('-')) {
    throw new Error(`catalog requires a sub-command.`);
  }

  if (!CATALOG_ACTIONS.includes(action)) {
    throw new Error(`Unknown catalog sub-command: ${action}`);
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    strict: true,
    options: CATALOG_OPTIONS,
  });

  return {
    command: 'catalog',
    action,
    positionals,
    root: values.root,
    game: undefined,
    extracted: undefined,
    assets: undefined,
    dump: undefined,
    out: values.out,
    data: undefined,
    zip: undefined,
    mode: undefined,
    only: undefined,
    skipMovies: false,
    compression: undefined,
    editable: false,
    force: values.force === true,
    clean: undefined,
    color: values['no-color'] === true ? false : values.color,
    json: values.json === true,
    list: false,
    help: values.help,
    strict: values.strict === true,
    catalogUrl: values.url,
    query: values.query,
    limit: values.limit === undefined ? undefined : Number.parseInt(values.limit, 10),
    timeout: values.timeout === undefined ? undefined : Number.parseInt(values.timeout, 10),
    date: values.date,
    from: values.from,
    to: values.to,
    after: values.after,
    before: values.before,
    on: values.on,
    year: values.year,
    month: values.month,
    day: values.day,
  };
}
