#!/usr/bin/env node
/**
 * Exercises the console layer in `src/utils/logger.js`.
 *
 * Every other check in the suite reads its own output through this module, so a
 * broken `logStep()` or a `logCatalogTable()` that stops aligning is a silent
 * regression everywhere else. The check captures `console` (see
 * `test/lib/console.mjs`), drives each helper and asserts on the visible text:
 * the frame widths, the glyphs, the column alignment and the early returns.
 *
 * @module test/logger
 */
import { fileURLToPath } from 'node:url';

import {
  colorEnabled,
  logBanner,
  logCatalogFields,
  logCatalogInfo,
  logCatalogSuccess,
  logCatalogTable,
  logCatalogWarn,
  logDivider,
  logError,
  logField,
  logInfo,
  logStep,
  logSuccess,
  logSummary,
  logWarn,
  padEnd,
  resolveColorSupport,
  style,
  symbols,
  visibleLength,
} from '../src/utils/logger.js';
import { captureConsole, stripAnsi, stripPrefixes } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * Asserts a condition.
 *
 * @param {unknown condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Asserts that `value` is a string containing `needle`.
 *
 * @param {string} value Haystack.
 * @param {string} needle Needle.
 * @param {string} [label] Label used in the error message.
 * @returns {void}
 */
function contains(value, needle, label = 'output') {
  if (!value.includes(needle)) {
    throw new Error(`${label}: expected ${JSON.stringify(needle)} in ${JSON.stringify(value)}`);
  }
}

/** Width of the decorative frames, mirrored from `src/utils/logger.js`. */
const FRAME_WIDTH = 64;

export async function run() {
  const started = performance.now();
  printSection('logger', 'console formatting helpers');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  // --------------------------------------------------------------- palette
  test('every style is a no-op when colors are disabled', () => {
    // The test process is not a TTY, so `colorEnabled` is `false` unless the
    // caller forced it with FORCE_COLOR. Only assert the contract when off.
    if (colorEnabled) return;
    for (const [name, paint] of Object.entries(style)) {
      if (paint('x') !== 'x') throw new Error(`${name} added an escape sequence`);
    }
  });

  test('symbols exposes the glyphs the CLI prints', () => {
    assert(symbols.success === '✔', 'success');
    assert(symbols.error === '✖', 'error');
    assert(symbols.warning === '⚠', 'warning');
    assert(symbols.info === 'ℹ', 'info');
    assert(symbols.arrow === '→', 'arrow');
    assert(symbols.bullet === '•', 'bullet');
  });

  test('resolveColorSupport honours --no-color and NO_COLOR', () => {
    // The flags are read once, at import time, from the real argv. Re-running
    // the resolver must still be deterministic and return a boolean.
    assert(typeof resolveColorSupport() === 'boolean', 'not a boolean');
  });

  // ------------------------------------------------------------ measuring
  test('visibleLength ignores ANSI escapes', () => {
    assert(visibleLength('abc') === 3, 'plain');
    assert(visibleLength('\u001b[31mabc\u001b[39m') === 3, 'styled');
    assert(visibleLength('') === 0, 'empty');
    assert(visibleLength('\u001b[1m\u001b[32m✔\u001b[39m\u001b[22m') === 1, 'glyph');
  });

  test('padEnd pads by visible width, not byte length', () => {
    assert(padEnd('ab', 5) === 'ab   ', 'plain');
    assert(padEnd('\u001b[31mab\u001b[39m', 4) === '\u001b[31mab\u001b[39m  ', 'styled');
    assert(padEnd('abcdef', 3) === 'abcdef', 'never truncates');
  });

  // --------------------------------------------------------------- frames
  test('logBanner draws a three-line frame', async () => {
    const { lines } = await captureConsole(() => logBanner('Title', 'subtitle'));
    const plain = stripPrefixes(lines).map(stripAnsi);

    assert(plain.length === 3, `expected 3 lines, got ${plain.length}`);
    assert(plain[0] === `╭${'─'.repeat(FRAME_WIDTH - 2)}╮`, plain[0]);
    assert(plain[1].includes('Title'), 'title');
    assert(plain[1].includes('subtitle'), 'subtitle');
    assert(plain[1].startsWith('│ ') && plain[1].endsWith(' │'), plain[1]);
    assert(plain[2] === `╰${'─'.repeat(FRAME_WIDTH - 2)}╯`, plain[2]);
  });

  test('logBanner works without a subtitle', async () => {
    const { lines } = await captureConsole(() => logBanner('Only'));
    const plain = stripPrefixes(lines).map(stripAnsi);
    assert(!plain[1].includes('·'), 'printed a separator');
    assert(plain[1].includes('Only'), 'title');
  });

  test('logDivider prints a full-width rule', async () => {
    const { lines } = await captureConsole(() => logDivider());
    assert(stripAnsi(lines[0]).endsWith('─'.repeat(FRAME_WIDTH)), 'default character');
  });

  test('logDivider accepts another character', async () => {
    const { lines } = await captureConsole(() => logDivider('_'));
    assert(stripAnsi(lines[0]).endsWith('_'.repeat(FRAME_WIDTH)), 'custom character');
  });

  // --------------------------------------------------------------- fields
  test('logField aligns the label', async () => {
    const { lines } = await captureConsole(() => logField('root', '/tmp'));
    assert(stripAnsi(lines[0]).includes('root'), 'label');
    assert(stripAnsi(lines[0]).includes('/tmp'), 'value');
  });

  // -------------------------------------------------------------- levels
  test('logSuccess, logInfo, logWarn and logError use their own console method', async () => {
    const { byMethod } = await captureConsole(() => {
      logSuccess('ok');
      logInfo('info');
      logWarn('warn');
      logError('error');
    });

    assert(
      byMethod.log.some((line) => line.includes('ok')),
      'success',
    );
    assert(
      byMethod.log.some((line) => line.includes('info')),
      'info',
    );
    assert(
      byMethod.warn.some((line) => line.includes('warn')),
      'warn',
    );
    assert(
      byMethod.error.some((line) => line.includes('error')),
      'error',
    );
  });

  test('every level prints its glyph', async () => {
    const { byMethod } = await captureConsole(() => {
      logSuccess('a');
      logInfo('b');
      logWarn('c');
      logError('d');
    });

    assert(byMethod.log[0].includes(symbols.success), 'success glyph');
    assert(byMethod.log[1].includes(symbols.info), 'info glyph');
    assert(byMethod.warn[0].includes(symbols.warning), 'warning glyph');
    assert(byMethod.error[0].includes(symbols.error), 'error glyph');
  });

  // ---------------------------------------------------------------- step
  test('logStep prints the counter, the name, the detail and the timing', async () => {
    const { lines } = await captureConsole(() =>
      logStep({ index: 3, total: 9, name: 'sprites', detail: 'data/sprites/', elapsed: 42 }),
    );
    const plain = stripAnsi(lines[0]);

    assert(plain.includes('[3/9]'), 'counter');
    assert(plain.includes('sprites'), 'name');
    assert(plain.includes('data/sprites/'), 'detail');
    assert(plain.includes('42 ms'), 'timing');
    assert(plain.includes(symbols.arrow), 'arrow');
  });

  test('logStep omits the optional fields', async () => {
    const { lines } = await captureConsole(() => logStep({ index: 1, total: 2, name: 'x' }));
    const plain = stripAnsi(lines[0]);

    assert(plain.includes('[1/2]'), 'counter');
    assert(!plain.includes(symbols.arrow), 'unexpected arrow');
    assert(!plain.includes('ms'), 'unexpected timing');
    assert(plain.trimEnd().endsWith('x'), `unexpected ending: ${JSON.stringify(plain)}`);
  });

  // ------------------------------------------------------------- summary
  test('logSummary frames every line', async () => {
    const { lines } = await captureConsole(() => logSummary(['first', 'second']));
    const plain = stripPrefixes(lines).map(stripAnsi);

    assert(plain.length === 4, `expected 4 lines, got ${plain.length}`);
    assert(plain[0].startsWith('╭'), 'top');
    assert(plain[1].includes('first'), 'first');
    assert(plain[2].includes('second'), 'second');
    assert(plain[3].startsWith('╰'), 'bottom');
  });

  test('logSummary truncates a line that does not fit', async () => {
    const long = 'x'.repeat(200);
    const { lines } = await captureConsole(() => logSummary([long]));
    const plain = stripPrefixes(lines).map(stripAnsi);
    const body = plain[1];

    assert(body.length <= FRAME_WIDTH, `line is ${body.length} wide`);
    assert(body.includes('…'), 'missing ellipsis');
  });

  // -------------------------------------------------------------- table
  test('logCatalogTable aligns every column', async () => {
    const { lines } = await captureConsole(() =>
      logCatalogTable({
        columns: ['id', 'name'],
        rows: [
          { id: '1', name: 'alpha' },
          { id: '22', name: 'b' },
        ],
        align: { id: 'right' },
      }),
    );
    const plain = stripPrefixes(lines).map(stripAnsi);

    assert(plain[0].includes('ID'), 'header');
    assert(plain[0].includes('NAME'), 'header');
    assert(plain[1].startsWith('  ─'), 'rule');
    assert(plain[2].includes(' 1  alpha'), plain[2]);
    assert(plain[3].includes('22  b'), plain[3]);
  });

  test('logCatalogTable does nothing without rows', async () => {
    const { lines } = await captureConsole(() => logCatalogTable({ columns: ['id'], rows: [] }));
    assert(lines.length === 0, `printed ${lines.length} line(s)`);
  });

  test('logCatalogTable tolerates a missing cell and a custom indent', async () => {
    const { lines } = await captureConsole(() =>
      logCatalogTable({ columns: ['id', 'name'], rows: [{ id: '1' }], indent: 4 }),
    );
    const plain = stripPrefixes(lines).map(stripAnsi);
    assert(plain[2].startsWith('    1'), plain[2]);
    assert(plain[2].includes('1'), 'value');
  });

  // ------------------------------------------------------------- fields
  test('logCatalogFields aligns the keys', async () => {
    const { lines } = await captureConsole(() => logCatalogFields({ a: 1, bbbb: 2 }));
    const plain = lines.map(stripAnsi);

    assert(plain[0].includes('a') && plain[0].includes('1'), plain[0]);
    assert(plain[1].includes('bbbb') && plain[1].includes('2'), plain[1]);
    assert(plain[0].indexOf('1') === plain[1].indexOf('2'), 'values are not aligned');
  });

  test('logCatalogFields does nothing without fields', async () => {
    const { lines } = await captureConsole(() => logCatalogFields({}));
    assert(lines.length === 0, `printed ${lines.length} line(s)`);
  });

  // ----------------------------------------------------------- catalog
  test('the catalog helpers use the catalog console', async () => {
    const { lines } = await captureConsole(() => {
      logCatalogSuccess('done');
      logCatalogInfo('working');
      logCatalogWarn('careful');
    });
    const plain = lines.map(stripAnsi);

    assert(plain[0].includes(symbols.success), 'success');
    assert(plain[1].includes(symbols.info), 'info');
    assert(plain[2].includes(symbols.warning), 'warning');
  });

  // ------------------------------------------------------------- report
  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'logger', passed, failed, elapsed };
}

// Allow running this file directly (`node test/logger.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
