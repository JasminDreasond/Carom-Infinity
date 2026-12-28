import TinyDebugger from 'tiny-essentials/libs/tools/TinyDebugger.js';

/**
 * Console wrappers used by the CLI.
 *
 * `TinyDebugger` prints a banner on construction, which would corrupt the
 * machine-readable output of `--json`. It is disabled in that case so stdout
 * only carries the JSON payload.
 */
const argv =
  typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv.slice(2) : [];
const quiet = argv.includes('--json');

/**
 * Reports whether a flag is present on the command line.
 *
 * @param {string} name Flag name to look for.
 * @returns {boolean} `true` when the flag is present (with or without a value).
 */
function hasFlag(name) {
  return argv.some((value) => value === name || value.startsWith(`${name}=`));
}

/**
 * Decides whether ANSI colors should be emitted.
 *
 * Precedence: `--no-color` > `--color` > `NO_COLOR` > `FORCE_COLOR` > TTY.
 *
 * @returns {boolean} `true` when ANSI colors may be written.
 */
export function resolveColorSupport() {
  if (hasFlag('--no-color')) return false;
  if (hasFlag('--color')) return true;

  const { NO_COLOR, FORCE_COLOR, TERM } =
    typeof process !== 'undefined' && process.env ? process.env : {};
  if (NO_COLOR !== undefined && NO_COLOR !== '') return false;
  if (FORCE_COLOR !== undefined && FORCE_COLOR !== '') return FORCE_COLOR !== '0';
  if (TERM === 'dumb') return false;

  return Boolean(typeof process !== 'undefined' && process.stdout && process.stdout.isTTY);
}

/** Whether ANSI escape codes may be written to the terminal. */
export const colorEnabled = resolveColorSupport();

/**
 * Builds a painter that wraps text in the given ANSI SGR codes.
 *
 * @param {number} open ANSI SGR code that starts the style.
 * @param {number} close ANSI SGR code that restores the previous style.
 * @returns {(text: string | number) => string} Painter for one style.
 */
function paint(open, close) {
  return (text) => (colorEnabled ? `\u001b[${open}m${text}\u001b[${close}m` : String(text));
}

/** ANSI text styles. Every helper is a no-op when colors are disabled. */
export const style = {
  bold: paint(1, 22),
  dim: paint(2, 22),
  italic: paint(3, 23),
  underline: paint(4, 24),
  red: paint(31, 39),
  green: paint(32, 39),
  yellow: paint(33, 39),
  blue: paint(34, 39),
  magenta: paint(35, 39),
  cyan: paint(36, 39),
  white: paint(37, 39),
  gray: paint(90, 39),
};

/** Glyphs used to build the CLI output. */
export const symbols = {
  success: '✔',
  error: '✖',
  warning: '⚠',
  info: 'ℹ',
  arrow: '→',
  bullet: '•',
};

/** Width used by the decorative frames. */
const FRAME_WIDTH = 64;

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

/**
 * Measures a string without counting ANSI escape codes.
 *
 * @param {string} value Text that may contain ANSI escapes.
 * @returns {number} Length of `value` ignoring ANSI escape codes.
 */
export function visibleLength(value) {
  return value.replace(ANSI_PATTERN, '').length;
}

/**
 * Pads a styled string to a visible width.
 *
 * @param {string} value Text to pad.
 * @param {number} width Target visible width.
 * @returns {string} `value` padded to `width` visible characters.
 */
export function padEnd(value, width) {
  return value + ' '.repeat(Math.max(0, width - visibleLength(value)));
}

/**
 * Truncates a styled string to `width` visible characters, keeping ANSI codes.
 *
 * @param {string} value Text to truncate.
 * @param {number} width Maximum visible width.
 * @returns {string} The truncated text, with an ellipsis when needed.
 */
function truncate(value, width) {
  if (visibleLength(value) <= width) return value;

  let result = '';
  let visible = 0;
  let index = 0;

  while (index < value.length && visible < width - 1) {
    if (value[index] === '\u001b') {
      const end = value.indexOf('m', index);
      result += value.slice(index, end + 1);
      index = end + 1;
      continue;
    }

    result += value[index];
    visible += 1;
    index += 1;
  }

  return colorEnabled ? `${result}\u2026\u001b[0m` : `${result}\u2026`;
}

/**
 * Creates a console wrapper for one component.
 *
 * @param {string} id Logger identifier.
 * @returns {ReturnType<typeof TinyDebugger.prototype.toConsole>} Console wrapper.
 */
function createLogger(id) {
  // `TinyDebugger` prints two informational lines from its constructor. They
  // are noise in a CLI, so they are dropped before reaching the console.
  const noise = new Set([
    'Emit logs of debug mode set to: ON',
    'Emit logs of debug mode set to: OFF',
    'Custom logger assigned.',
  ]);
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const logger = {};

  for (const method of /** @type {const} */ (['log', 'info', 'warn', 'error', 'debug'])) {
    logger[method] = (...args) => {
      if (typeof args[1] === 'string' && noise.has(args[1])) return;
      console[method](...args);
    };
  }

  const instance = new TinyDebugger({
    logger,
    id: `[_main_class_${id}_reset_]`,
    debugMode: !quiet,
    useLogColors: colorEnabled,
  });

  return instance.toConsole();
}

export const blogger = createLogger('build');
export const alogger = createLogger('app');
export const mlogger = createLogger('mod');

/**
 * Dedicated logger for the `catalog` command.
 *
 * Keeping it separate means `[catalog]` lines can be told apart from the build
 * pipeline at a glance, and it gives the command a single place to grow its own
 * formatting helpers (see {@link logCatalogTable}).
 */
export const clogger = createLogger('catalog');

/**
 * Prints a framed title, e.g. the tool banner.
 *
 * @param {string} title Title to print.
 * @param {string} [subtitle] Optional subtitle.
 * @returns {void}
 */
export function logBanner(title, subtitle) {
  const inner = FRAME_WIDTH - 2;
  const heading = subtitle ? `${title} ${style.gray(`· ${subtitle}`)}` : title;
  const headingWidth = visibleLength(heading);

  blogger.log(style.blue(`╭${'─'.repeat(inner)}╮`));
  blogger.log(
    `${style.blue('│')} ${style.bold(style.cyan(heading))}${' '.repeat(
      Math.max(0, inner - 1 - headingWidth),
    )}${style.blue('│')}`,
  );
  blogger.log(style.blue(`╰${'─'.repeat(inner)}╯`));
}

/**
 * Prints an indented `label   value` line.
 *
 * @param {string} label Field label.
 * @param {string} value Field value.
 * @returns {void}
 */
export function logField(label, value) {
  blogger.log(`  ${style.gray(label.padEnd(8))} ${style.white(value)}`);
}

/**
 * Prints a full-width rule.
 *
 * @param {string} [character] Character used for the rule.
 * @returns {void}
 */
export function logDivider(character = '─') {
  blogger.log(style.gray(character.repeat(FRAME_WIDTH)));
}

/**
 * Prints a success line.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logSuccess(message) {
  blogger.log(`${style.green(symbols.success)} ${message}`);
}

/**
 * Prints an informational line.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logInfo(message) {
  blogger.log(`${style.blue(symbols.info)} ${message}`);
}

/**
 * Prints a warning line.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logWarn(message) {
  blogger.warn(`${style.yellow(symbols.warning)} ${message}`);
}

/**
 * Prints an error line.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logError(message) {
  blogger.error(`${style.red(symbols.error)} ${message}`);
}

/**
 * Prints a single build step, e.g. `✔ [3/9] sprites → data/sprites.json   412 ms`.
 *
 * @param {{ index: number; total: number; name: string; detail?: string; elapsed?: number }} step Step to print.
 * @returns {void}
 */
export function logStep({ index, total, name, detail, elapsed }) {
  const counter = style.gray(`[${index}/${total}]`);
  const label = style.cyan(name.padEnd(14));
  const target = detail === undefined ? '' : `${style.gray(symbols.arrow)} ${style.white(detail)}`;
  const timing = elapsed === undefined ? '' : style.gray(`${String(elapsed).padStart(6)} ms`);

  blogger.log(
    `  ${style.green(symbols.success)} ${counter} ${label} ${target} ${timing}`.trimEnd(),
  );
}

/**
 * Prints a framed summary block.
 *
 * @param {string[]} lines Pre-formatted (optionally styled) lines.
 * @returns {void}
 */
export function logSummary(lines) {
  const inner = FRAME_WIDTH - 2;

  blogger.log(style.green(`╭${'─'.repeat(inner)}╮`));
  for (const line of lines) {
    const fitted = truncate(line, inner - 2);
    blogger.log(`${style.green('│')} ${padEnd(fitted, inner - 2)} ${style.green('│')}`);
  }
  blogger.log(style.green(`╰${'─'.repeat(inner)}╯`));
}

/**
 * Prints a table of catalog rows, sizing every column to its widest cell.
 *
 * The catalog is the only command that prints tabular data, so it owns its own
 * renderer instead of bending `logStep()` into shape. Columns are padded by
 * visible width, which keeps the alignment correct even when a cell is styled.
 *
 * @param {object} options Table options.
 * @param {string[]} options.columns Column headers, in display order.
 * @param {Array<Record<string, string | number>>} options.rows Rows to print.
 * @param {Record<string, 'left' | 'right'>} [options.align]
 *   Per-column alignment. Defaults to `left`.
 * @param {number} [options.indent] Left margin (default: 2).
 * @returns {void}
 */
export function logCatalogTable({ columns, rows, align = {}, indent = 2 }) {
  if (rows.length === 0) return;

  const cells = rows.map((row) =>
    Object.fromEntries(columns.map((column) => [column, String(row[column] ?? '')])),
  );

  const widths = Object.fromEntries(
    columns.map((column) => [
      column,
      Math.max(column.length, ...cells.map((row) => row[column].length)),
    ]),
  );

  const margin = ' '.repeat(indent);
  const header = columns.map((column) => column.toUpperCase().padEnd(widths[column])).join('  ');

  clogger.log(`${margin}${style.bold(header)}`);
  clogger.log(`${margin}${style.gray('─'.repeat(header.length))}`);

  for (const row of cells) {
    const line = columns
      .map((column) => {
        const value = row[column];
        return align[column] === 'right'
          ? value.padStart(widths[column])
          : value.padEnd(widths[column]);
      })
      .join('  ');

    clogger.log(`${margin}${line}`);
  }
}

/**
 * Prints a `key   value` block, e.g. the cached session header.
 *
 * @param {Record<string, unknown>} fields Fields to print.
 * @param {{ indent?: number }} [options] Formatting options.
 * @returns {void}
 */
export function logCatalogFields(fields, { indent = 2 } = {}) {
  const entries = Object.entries(fields);
  if (entries.length === 0) return;

  const width = Math.max(...entries.map(([key]) => key.length));
  const margin = ' '.repeat(indent);

  for (const [key, value] of entries) {
    clogger.log(`${margin}${style.cyan(key.padEnd(width))}  ${value}`);
  }
}

/**
 * Prints the outcome of a catalog command, e.g. `✔ 12 of 4769 level set(s)`.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logCatalogSuccess(message) {
  clogger.log(`${style.green(symbols.success)} ${message}`);
}

/**
 * Prints an informational line from the catalog command.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logCatalogInfo(message) {
  clogger.log(`${style.blue(symbols.info)} ${message}`);
}

/**
 * Prints a warning from the catalog command.
 *
 * @param {string} message Text to print.
 * @returns {void}
 */
export function logCatalogWarn(message) {
  clogger.warn(`${style.yellow(symbols.warning)} ${message}`);
}
