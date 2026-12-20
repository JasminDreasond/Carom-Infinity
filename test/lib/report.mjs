/**
 * Console reporter for the test suite.
 *
 * It is a thin layer on top of the project's own logger (`src/utils/logger.js`), so
 * the tests share the exact same palette, glyphs and TinyDebugger-backed output
 * as the builder. Only the test-specific layout (sections, progress, summary)
 * lives here.
 *
 * @module test/lib/report
 */
import {
  blogger,
  logBanner,
  logField,
  logSummary,
  style,
  symbols,
  visibleLength,
} from '../../src/utils/logger.js';

/** Project palette, re-exported under the short name the tests use. */
export const c = style;

/** Glyphs used by the tests, mapped onto the shared `symbols`. */
export const glyph = {
  pass: symbols.success,
  fail: symbols.error,
  skip: '○',
  info: symbols.info,
  arrow: symbols.arrow,
  bullet: symbols.bullet,
  clock: '⏱',
};

/**
 * @param {number} ms
 * @returns {string} Human readable duration, e.g. `412 ms` or `1.3 s`.
 */
export function formatDuration(ms) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * @param {number} bytes
 * @returns {string} Human readable byte size.
 */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

/** Prints the framed suite banner. */
export function printBanner() {
  logBanner('Carom Infinity', 'test suite');
  blogger.log('');
}

/**
 * Prints the header of a test section.
 *
 * @param {string} title
 * @param {string} [subtitle]
 */
export function printSection(title, subtitle) {
  blogger.log(style.bold(style.white(title)));
  if (subtitle) blogger.log(`  ${style.gray(subtitle)}`);
}

/**
 * Prints a `label   value` field aligned with the rest of the output.
 *
 * @param {string} label
 * @param {string} value
 */
export function printField(label, value) {
  logField(label, value);
}

/**
 * Prints a horizontal rule aligned with the test output.
 *
 * @param {number} [width] Number of box-drawing characters to print.
 */
export function printRule(width = 60) {
  blogger.log(style.gray(`  ${'─'.repeat(width)}`));
}

/**
 * Pads a value so a column of rows lines up, ignoring ANSI escape codes.
 *
 * @param {string} value Text to pad.
 * @param {number} width Minimum width.
 * @returns {string} The padded text.
 */
export function pad(value, width) {
  return value + ' '.repeat(Math.max(0, width - visibleLength(value)));
}

/**
 * Creates an in-place progress line (only when stdout is a TTY, so CI logs stay
 * readable).
 *
 * @param {number} total
 * @returns {{ tick: (index: number, label: string) => void; clear: () => void }}
 */
export function createProgress(total) {
  const isTTY = Boolean(process.stdout.isTTY);
  const width = String(total).length;

  return {
    tick(index, label) {
      if (!isTTY) return;
      const counter = `${String(index).padStart(width)}/${total}`;
      process.stdout.write(`\r\u001b[2K  ${style.gray(`[${counter}]`)} ${style.gray(label)}`);
    },
    clear() {
      if (!isTTY) return;
      process.stdout.write('\r\u001b[2K');
    },
  };
}

/**
 * Prints the pass/fail/timing line of a section.
 *
 * @param {{ passed: number; failed: number; elapsed: number }} result
 */
export function printResult({ passed, failed, elapsed }) {
  const parts = [
    `${style.green(symbols.success)} ${style.green(String(passed))} passed`,
    `${failed > 0 ? style.red(symbols.error) : style.gray(symbols.error)} ${failed > 0 ? style.red(String(failed)) : style.gray('0')} failed`,
    style.gray(`${glyph.clock} ${formatDuration(elapsed)}`),
  ];
  blogger.log(`  ${parts.join(style.gray('   '))}`);
  blogger.log('');
}

/**
 * Prints the final summary table.
 *
 * @param {Array<{ title: string; passed: number; failed: number; elapsed: number }>} results
 * @returns {boolean} `true` when every section passed.
 */
export function printSummary(results) {
  const ok = results.every((r) => r.failed === 0);
  const totalPassed = results.reduce((sum, r) => sum + r.passed, 0);
  const totalFailed = results.reduce((sum, r) => sum + r.failed, 0);
  const totalTime = results.reduce((sum, r) => sum + r.elapsed, 0);

  const heading = ok
    ? `${style.green(symbols.success)} ${style.bold(style.green('All checks passed'))}`
    : `${style.red(symbols.error)} ${style.bold(style.red('Some checks failed'))}`;
  const detail = style.gray(
    `${totalPassed} passed   ${totalFailed} failed   ${glyph.clock} ${formatDuration(totalTime)}`,
  );

  logSummary([heading, detail]);
  return ok;
}
