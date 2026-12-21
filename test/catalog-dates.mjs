#!/usr/bin/env node
/**
 * Exercises the publication-date filter of the catalog
 * (`src/builders/catalog/dates.js`).
 *
 * The parser is the only thing between a person typing `--date 2020-05` and
 * the rows `catalog list` prints, so the check is table-driven: one row per
 * expression and date, plus the intersections the CLI builds from
 * `--from`/`--to`/`--year`/`--month`.
 *
 * Nothing here touches the network or the game installation.
 *
 * @module test/catalog-dates
 */
import { fileURLToPath } from 'node:url';

import {
  createDateFilter,
  describeDateFilter,
  intersectDateFilters,
  isDateFilterEmpty,
  matchesDateFilter,
  parseDateFilter,
} from '../src/builders/catalog/dates.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/**
 * @param {boolean} condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Asserts that `body` throws with a message containing `needle`.
 *
 * @param {() => unknown} body Call to run.
 * @param {string} needle Expected substring.
 * @param {string} label Assertion name.
 * @returns {void}
 */
function rejects(body, needle, label) {
  try {
    body();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (!message.includes(needle)) {
      throw new Error(
        `${label}: expected ${JSON.stringify(needle)}, got ${JSON.stringify(message)}`,
      );
    }

    return;
  }

  throw new Error(`${label}: expected a rejection containing ${JSON.stringify(needle)}`);
}

export async function run() {
  const started = performance.now();
  printSection('catalog-dates', 'publication-date filters of the catalog');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  // ----------------------------------------------------------- parsing
  test('a year covers the whole year', () => {
    const filter = parseDateFilter('2020');

    assert(matchesDateFilter('2020-01-01', filter), 'first day');
    assert(matchesDateFilter('2020-12-31', filter), 'last day');
    assert(!matchesDateFilter('2019-12-31', filter), 'before');
    assert(!matchesDateFilter('2021-01-01', filter), 'after');
  });

  test('a month covers the whole month', () => {
    const filter = parseDateFilter('2020-02');

    assert(matchesDateFilter('2020-02-01', filter), 'first day');
    assert(matchesDateFilter('2020-02-29', filter), 'leap day');
    assert(!matchesDateFilter('2020-03-01', filter), 'next month');
  });

  test('a day covers a single day', () => {
    const filter = parseDateFilter('2020-05-17');

    assert(matchesDateFilter('2020-05-17', filter), 'same day');
    assert(!matchesDateFilter('2020-05-18', filter), 'next day');
  });

  test('a timestamp keeps the date', () => {
    const filter = parseDateFilter('2020-05-17T12:34:56Z');

    assert(matchesDateFilter('2020-05-17', filter), 'same day');
    assert(!matchesDateFilter('2020-05-18', filter), 'next day');
  });

  test('slashes are accepted as separators', () => {
    const filter = parseDateFilter('2020/05/17');
    assert(matchesDateFilter('2020-05-17', filter), 'same day');
  });

  // ----------------------------------------------------------- ranges
  test('ranges are inclusive', () => {
    const filter = parseDateFilter('2020-05..2020-06');

    assert(matchesDateFilter('2020-05-01', filter), 'first day');
    assert(matchesDateFilter('2020-06-30', filter), 'last day');
    assert(!matchesDateFilter('2020-04-30', filter), 'before');
    assert(!matchesDateFilter('2020-07-01', filter), 'after');
  });

  test('ranges accept open ends', () => {
    assert(matchesDateFilter('2099-01-01', parseDateFilter('2020-05-01..')), 'open end');
    assert(matchesDateFilter('2000-01-01', parseDateFilter('..2020-05-31')), 'open start');
  });

  test('comparisons are inclusive or exclusive', () => {
    assert(matchesDateFilter('2020-05-01', parseDateFilter('>=2020-05')), '>=');
    assert(!matchesDateFilter('2020-05-31', parseDateFilter('>2020-05')), '>');
    assert(matchesDateFilter('2020-05-31', parseDateFilter('<=2020-05')), '<=');
    assert(!matchesDateFilter('2020-05-01', parseDateFilter('<2020-05')), '<');
  });

  test('a comma is a union', () => {
    const filter = parseDateFilter('2020, 2022');

    assert(matchesDateFilter('2020-01-01', filter), '2020');
    assert(matchesDateFilter('2022-01-01', filter), '2022');
    assert(!matchesDateFilter('2021-01-01', filter), '2021');
  });

  // ------------------------------------------------------ components
  test('components are ANDed with the ranges', () => {
    const filter = intersectDateFilters(
      parseDateFilter('2020'),
      createDateFilter({ month: 5, day: 17 }),
    );

    assert(matchesDateFilter('2020-05-17', filter), 'match');
    assert(!matchesDateFilter('2020-05-18', filter), 'wrong day');
    assert(!matchesDateFilter('2021-05-17', filter), 'wrong year');
  });

  test('a month alone repeats every year', () => {
    const filter = createDateFilter({ month: 5 });

    assert(matchesDateFilter('2020-05-01', filter), '2020');
    assert(matchesDateFilter('2021-05-01', filter), '2021');
    assert(!matchesDateFilter('2021-06-01', filter), 'June');
  });

  test('contradictory components match nothing', () => {
    const filter = intersectDateFilters(
      createDateFilter({ year: 2020 }),
      createDateFilter({ year: 2021 }),
    );

    assert(filter.impossible, 'expected an impossible filter');
    assert(!matchesDateFilter('2020-01-01', filter), 'matched');
  });

  // --------------------------------------------------------- errors
  test('an invalid expression is rejected', () => {
    rejects(() => parseDateFilter(''), 'expected a date expression', 'empty');
    rejects(() => parseDateFilter('nope'), 'is not a date', 'word');
    rejects(() => parseDateFilter('2020-13'), 'has no month', 'month');
    rejects(() => parseDateFilter('2020-02-30'), 'not a real date', 'day');
    rejects(() => parseDateFilter('2021..2020'), 'starts after it ends', 'backwards');
  });

  test('an invalid component is rejected', () => {
    rejects(() => createDateFilter({ month: 13 }), 'month must be an integer', 'month');
    rejects(() => createDateFilter({ day: 0 }), 'day must be an integer', 'day');
    rejects(() => createDateFilter({ year: 0 }), 'year must be an integer', 'year');
  });

  // --------------------------------------------------------- helpers
  test('an empty filter matches everything', () => {
    const filter = createDateFilter();

    assert(isDateFilterEmpty(filter), 'not empty');
    assert(matchesDateFilter('2020-01-01', filter), 'date');
    assert(matchesDateFilter('', filter), 'empty');
  });

  test('a non-empty filter rejects entries without a date', () => {
    assert(!matchesDateFilter('', parseDateFilter('2020')), 'empty');
    assert(!matchesDateFilter(undefined, parseDateFilter('2020')), 'undefined');
    assert(!matchesDateFilter('not-a-date', parseDateFilter('2020')), 'garbage');
  });

  test('a filter is described the way it was typed', () => {
    assert(describeDateFilter(parseDateFilter('2020-05')) === '2020-05-01..2020-05-31', 'month');
    assert(describeDateFilter(createDateFilter({ year: 2020 })) === 'year=2020', 'year');
  });

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'catalog-dates', passed, failed, elapsed };
}

// Allow running this file directly (`node test/catalog-dates.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
