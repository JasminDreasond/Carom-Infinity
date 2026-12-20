/**
 * Captures everything the CLI writes through `console`.
 *
 * `src/utils/logger.js` is a thin layer over `tiny-essentials`' `TinyDebugger`,
 * which ultimately calls `console.log` / `console.info` / `console.warn` /
 * `console.error`. Patching those four methods is enough to assert on the
 * formatted output without spawning a process, and it keeps the test fast
 * enough to run on every keystroke.
 *
 * @module test/lib/console
 */

/** Console methods the logger may reach for. */
const METHODS = ['log', 'info', 'warn', 'error', 'debug'];

/**
 * Removes ANSI escape codes.
 *
 * @param {string} value Text that may contain escapes.
 * @returns {string} The plain text.
 */
export function stripAnsi(value) {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

/**
 * Runs `body` with `console` and `process.stdout` captured.
 *
 * `src/utils/logger.js` writes through `console`, but `--json` payloads go straight
 * to `process.stdout.write`, so both are captured and merged in order.
 *
 * ANSI escapes are stripped by default: the assertions are about the text the
 * user reads, and whether `style.*` emitted an escape depends on the terminal
 * the suite happens to run in (`FORCE_COLOR`, `NO_COLOR`, a TTY, ...). Pass
 * `{ ansi: true }` to keep them.
 *
 * @template T
 * @param {() => T | Promise<T>} body Function to run.
 * @param {{ ansi?: boolean }} [options] Keep the escape sequences.
 * @returns {Promise<{ result: T; lines: string[]; text: string; byMethod: Record<string, string[]> }>}
 *   The return value of `body` and everything it printed.
 */
export async function captureConsole(body, { ansi = false } = {}) {
  /** @type {string[]} */
  const lines = [];
  /** @type {Record<string, string[]>} */
  const byMethod = Object.fromEntries(METHODS.map((method) => [method, []]));

  /**
   * Normalises one captured line.
   *
   * @param {string} line Raw line.
   * @returns {string} The line the assertions see.
   */
  const clean = (line) => (ansi ? line : stripAnsi(line));

  const original = /** @type {Record<string, unknown>} */ (console);
  /** @type {Record<string, unknown>} */
  const saved = {};

  for (const method of METHODS) {
    saved[method] = original[method];
    original[method] = (/** @type {unknown[]} */ ...args) => {
      const line = clean(args.map((value) => String(value)).join(' '));
      lines.push(line);
      byMethod[method].push(line);
    };
  }

  const savedWrite = process.stdout.write.bind(process.stdout);
  const savedErrorWrite = process.stderr.write.bind(process.stderr);

  /**
   * Captures a raw write.
   *
   * @param {unknown} chunk Chunk to write.
   * @returns {boolean} Always `true`.
   */
  const write = (chunk) => {
    const text = String(chunk).replace(/\n$/, '');
    for (const line of text.split('\n')) {
      const value = clean(line);
      lines.push(value);
      byMethod.log.push(value);
    }
    return true;
  };

  process.stdout.write = /** @type {any} */ (write);
  process.stderr.write = /** @type {any} */ (write);

  try {
    const result = await body();
    return { result, lines, text: lines.join('\n'), byMethod };
  } finally {
    process.stdout.write = savedWrite;
    process.stderr.write = savedErrorWrite;
    for (const method of METHODS) original[method] = saved[method];
  }
}

/**
 * Removes the `[component] ` prefix `TinyDebugger` puts in front of every line.
 *
 * @param {string} line Raw line.
 * @returns {string} The line without the prefix.
 */
export function stripPrefix(line) {
  return line.replace(/^\[[^\]]+\]\s?/, '');
}

/**
 * Removes the `[component] ` prefix from every line.
 *
 * @param {string[]} lines Raw lines.
 * @returns {string[]} The lines without the prefix.
 */
export function stripPrefixes(lines) {
  return lines.map(stripPrefix);
}
