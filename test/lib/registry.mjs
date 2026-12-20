/**
 * The registry every layer writes to while it is tested.
 *
 * The three layers of the project are validated in one process, and the whole
 * point of this module is that nothing is silent: every file, class or export
 * is recorded with the layer that touched it, the path the game registered it
 * under (`dump/hash.json` when there is one) and the outcome. The registry
 * prints each entry as it happens and keeps the list for the final report.
 *
 * ```js
 * const report = new Report();
 *
 * report.pass('data', 'src/data/Ball.js', { path: 'Resources/Ball.Sequence' });
 * report.fail('api', 'Game#pack', { path: 'data/levels.json', detail: 'boom' });
 * report.print();
 * ```
 *
 * @module test/lib/registry
 */
import { style } from '../../src/utils/logger.js';
import { formatDuration, pad } from './report.mjs';

/**
 * The layer a check belongs to.
 *
 * @type {Readonly<Record<'builders' | 'data' | 'api', string>>}
 */
export const LAYER = Object.freeze({
  builders: 'builders',
  data: 'data',
  api: 'api',
});

/** @typedef {'pass' | 'fail' | 'skip'} Status */

/**
 * @typedef {object} Entry
 * @property {string} layer Layer the entry belongs to.
 * @property {Status} status Outcome.
 * @property {string} name File, class or method that was checked.
 * @property {string} path Path the game registered it under, when there is one.
 * @property {string} detail Extra information (error message, reason, count).
 */

/**
 * The glyph of each status.
 *
 * @type {Readonly<Record<Status, string>>}
 */
const GLYPH = Object.freeze({ pass: '✔', fail: '✖', skip: '○' });

/**
 * The colour of each status.
 *
 * @type {Readonly<Record<Status, (value: string) => string>>}
 */
const COLOR = Object.freeze({ pass: style.green, fail: style.red, skip: style.yellow });

/**
 * Collects the result of every check and prints the final report.
 */
export class Report {
  /**
   * @param {object} [options] Report options.
   * @param {boolean} [options.live] Print each entry as it is recorded.
   * @param {boolean} [options.showPass] Print the successful entries too.
   *   Failures and skips are always printed.
   * @param {NodeJS.WriteStream} [options.stream] Stream to write to.
   */
  constructor({ live = true, showPass = true, stream = process.stdout } = {}) {
    /** Whether each entry is printed as it is recorded. */
    this.live = live;
    /** Whether the successful entries are printed too. */
    this.showPass = showPass;
    /** Stream the live output goes to. */
    this.stream = stream;
    /** Every entry, in the order it was recorded. */
    this.entries = [];
    /** When the report was created. */
    this.started = performance.now();
  }

  /**
   * Records an entry.
   *
   * @param {string} layer Layer the check belongs to.
   * @param {Status} status Outcome.
   * @param {string} name File, class or method that was checked.
   * @param {{ path?: string, detail?: string }} [options] Extra information.
   * @returns {Entry} The entry, for chaining.
   */
  record(layer, status, name, { path = '', detail = '' } = {}) {
    /** @type {Entry} */
    const entry = { layer, status, name, path, detail };

    this.entries.push(entry);

    // `--no-pass` keeps the failures and the skips, which are the lines a red
    // run is about; the passes are only noise once a suite is green.
    if (this.live && (this.showPass || status !== 'pass')) {
      this.stream.write(`${this.format(entry)}\n`);
    }

    return entry;
  }

  /**
   * Records a pass.
   *
   * @param {string} layer Layer the check belongs to.
   * @param {string} name File, class or method that was checked.
   * @param {{ path?: string, detail?: string }} [options] Extra information.
   * @returns {Entry} The entry.
   */
  pass(layer, name, options) {
    return this.record(layer, 'pass', name, options);
  }

  /**
   * Records a failure.
   *
   * @param {string} layer Layer the check belongs to.
   * @param {string} name File, class or method that was checked.
   * @param {{ path?: string, detail?: string }} [options] Extra information.
   * @returns {Entry} The entry.
   */
  fail(layer, name, options) {
    return this.record(layer, 'fail', name, options);
  }

  /**
   * Records a skip.
   *
   * @param {string} layer Layer the check belongs to.
   * @param {string} name File, class or method that was skipped.
   * @param {{ path?: string, detail?: string }} [options] Extra information.
   * @returns {Entry} The entry.
   */
  skip(layer, name, options) {
    return this.record(layer, 'skip', name, options);
  }

  /** @returns {Entry[]} The entries that failed. */
  get failures() {
    return this.entries.filter((entry) => entry.status === 'fail');
  }

  /** @returns {Entry[]} The entries that were skipped. */
  get skips() {
    return this.entries.filter((entry) => entry.status === 'skip');
  }

  /** @returns {Entry[]} The entries that passed. */
  get passes() {
    return this.entries.filter((entry) => entry.status === 'pass');
  }

  /**
   * Formats one entry the way the live output and the report print it.
   *
   * @param {Entry} entry Entry to format.
   * @returns {string} The line.
   */
  format(entry) {
    const icon = COLOR[entry.status](GLYPH[entry.status]);
    const layer = style.gray(`[${entry.layer}]`);
    const name = style.white(entry.name);
    const path = entry.path.length > 0 ? ` ${style.gray(`<- ${entry.path}`)}` : '';
    const detail = entry.detail.length > 0 ? ` ${style.gray(`(${entry.detail})`)}` : '';

    return `  ${icon} ${layer} ${name}${path}${detail}`;
  }

  /**
   * Prints the final report: one block per layer with the failures and the
   * skips, then the totals.
   *
   * @param {NodeJS.WriteStream} [stream] Stream to write to.
   * @returns {boolean} `true` when every entry passed.
   */
  print(stream = process.stdout) {
    const layers = new Map();

    for (const entry of this.entries) {
      const list = layers.get(entry.layer) ?? [];
      list.push(entry);
      layers.set(entry.layer, list);
    }

    for (const [layer, entries] of layers) {
      const failed = entries.filter((entry) => entry.status === 'fail');
      const skipped = entries.filter((entry) => entry.status === 'skip');
      const passed = entries.length - failed.length - skipped.length;

      stream.write('\n');
      stream.write(
        `  ${style.bold(style.white(layer))}  ` +
          `${style.gray(
            `${entries.length} checked   ${passed} passed   ${failed.length} failed   ${skipped.length} skipped`,
          )}\n`,
      );

      for (const entry of [...failed, ...skipped]) {
        stream.write(`    ${this.format(entry).trimStart()}\n`);
      }
    }

    const failures = this.failures.length;
    const skips = this.skips.length;
    const total = this.entries.length;
    const elapsed = performance.now() - this.started;

    stream.write('\n');
    stream.write(`  ${style.gray('─'.repeat(60))}\n`);
    stream.write(
      `  ${style.gray('total')}  ${total} checked   ` +
        `${style.green(`${total - failures - skips} passed`)}   ` +
        `${failures > 0 ? style.red(`${failures} failed`) : style.gray('0 failed')}   ` +
        `${skips > 0 ? style.yellow(`${skips} skipped`) : style.gray('0 skipped')}   ` +
        `${style.gray(formatDuration(elapsed))}\n`,
    );

    return failures === 0;
  }
}

/**
 * Formats a `label   value` row aligned with the rest of the report.
 *
 * @param {string} label Label.
 * @param {string | number} value Value.
 * @returns {string} The row.
 */
export function row(label, value) {
  return `  ${style.gray(pad(String(value), 8))} ${label}`;
}

/**
 * Reads the report flags from the command line.
 *
 * - `--no-pass` (or `--failures-only`) hides the successful entries and keeps
 *   the failures and the skips;
 * - `--quiet` hides every per-file line (same as `QUIET=1`).
 *
 * @param {string[]} [argv] Arguments to read; defaults to `process.argv`.
 * @returns {{ live: boolean, showPass: boolean }} The report options.
 */
export function reportOptions(argv = process.argv.slice(2)) {
  const flags = new Set(argv);

  return {
    live: !flags.has('--quiet') && process.env.QUIET !== '1',
    showPass: !flags.has('--no-pass') && !flags.has('--failures-only'),
  };
}
