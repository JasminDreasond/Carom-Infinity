/**
 * Publication-date filters for the level catalog.
 *
 * Every level set advertises a `date` column (`YYYY-MM-DD`), which is the only
 * thing a search can rely on. This module turns the many ways a person writes
 * "published in 2020", "before May 2019" or "between March and June 2021"
 * into one value — a {@link DateFilter} — and answers whether an entry matches
 * it.
 *
 * The syntax is deliberately small and composable:
 *
 * | Expression            | Matches                                            |
 * | :-------------------- | :------------------------------------------------- |
 * | `2020`                | the whole year 2020                                |
 * | `2020-05`             | May 2020                                           |
 * | `2020-05-17`          | that day                                           |
 * | `2020-05-17T12:00Z`   | that day (the time is ignored)                     |
 * | `2020..2021`          | 2020-01-01 through 2021-12-31, inclusive           |
 * | `2020-05..2020-06`    | May and June 2020                                  |
 * | `2020-05-01..`        | from 2020-05-01 onwards                            |
 * | `..2020-05-31`        | up to 2020-05-31                                   |
 * | `>=2020-05`           | 2020-05-01 onwards                                 |
 * | `>2020-05`            | 2020-06-01 onwards                                 |
 * | `<=2020-05`           | up to 2020-05-31                                   |
 * | `<2020-05`            | up to 2020-04-30                                   |
 * | `2020, 2022`          | 2020 or 2022 (a comma is an OR)                    |
 *
 * A filter also carries the `--year`/`--month`/`--day` components, which are
 * ANDed with the ranges and with each other, so `--month 5` means "every May"
 * and `--year 2020 --month 5` means "May 2020".
 *
 * Dates are compared as `YYYY-MM-DD` strings, which sorts correctly and avoids
 * the time-zone trap of `new Date('2020-05-17')` (UTC) versus
 * `new Date(2020, 4, 17)` (local).
 *
 * @module builders/catalog/dates
 */

/**
 * One inclusive range. `null` means "unbounded on that side".
 *
 * @typedef {object} DateRange
 * @property {string | null} from First day, `YYYY-MM-DD`, or `null`.
 * @property {string | null} to Last day, `YYYY-MM-DD`, or `null`.
 */

/**
 * A publication-date filter.
 *
 * - `ranges` is a union: an entry matches when it falls inside **any** range.
 *   An empty list means "no range restriction".
 * - `year`, `month` and `day` are ANDed with the ranges and with each other.
 * - `impossible` short-circuits every check to `false`, so two contradictory
 *   filters can be intersected without a special case at the call site.
 *
 * @typedef {object} DateFilter
 * @property {DateRange[]} ranges Ranges to match, in order.
 * @property {number | null} year Required year, or `null`.
 * @property {number | null} month Required month (`1`-`12`), or `null`.
 * @property {number | null} day Required day of the month (`1`-`31`), or `null`.
 * @property {boolean} impossible When `true`, nothing matches.
 */

/**
 * Values {@link createDateFilter} accepts: the components may arrive as the
 * strings the command line gives us.
 *
 * @typedef {object} DateFilterParts
 * @property {DateRange[]} [ranges] Ranges to match.
 * @property {number | string | null} [year] Required year.
 * @property {number | string | null} [month] Required month.
 * @property {number | string | null} [day] Required day of the month.
 * @property {boolean} [impossible] When `true`, nothing matches.
 */

/** Matches a resolved `YYYY-MM-DD` date. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Builds an empty filter.
 *
 * @param {DateFilterParts} [parts] Values to start from.
 * @returns {DateFilter} The filter.
 */
export function createDateFilter(parts = {}) {
  return {
    ranges: Array.isArray(parts.ranges) ? parts.ranges.map(normalizeRange) : [],
    year: normalizeComponent(parts.year, 'year', 1, 9999),
    month: normalizeComponent(parts.month, 'month', 1, 12),
    day: normalizeComponent(parts.day, 'day', 1, 31),
    impossible: parts.impossible === true,
  };
}

/**
 * Parses a date expression into a filter.
 *
 * @param {string} expression Expression to parse (see the module table).
 * @returns {DateFilter} The filter.
 * @throws {Error} When the expression is empty or malformed.
 */
export function parseDateFilter(expression) {
  if (typeof expression !== 'string' || expression.trim().length === 0) {
    throw new Error('parseDateFilter: expected a date expression.');
  }

  /** @type {DateRange[]} */
  const ranges = [];

  for (const part of expression.split(',')) {
    const text = part.trim();
    if (text.length > 0) ranges.push(parseRange(text));
  }

  if (ranges.length === 0) {
    throw new Error(`parseDateFilter: ${JSON.stringify(expression)} has no date.`);
  }

  return createDateFilter({ ranges });
}

/**
 * Intersects two filters, which is how the CLI combines `--date`, `--from`,
 * `--to` and friends.
 *
 * @param {DateFilter | undefined} left First filter.
 * @param {DateFilter | undefined} right Second filter.
 * @returns {DateFilter} A filter that matches only what both match.
 */
export function intersectDateFilters(left, right) {
  if (left === undefined) return right === undefined ? createDateFilter() : right;
  if (right === undefined) return left;

  const a = createDateFilter(left);
  const b = createDateFilter(right);
  const ranges = intersectRanges(a.ranges, b.ranges);
  const year = combineComponent(a.year, b.year);
  const month = combineComponent(a.month, b.month);
  const day = combineComponent(a.day, b.day);

  return createDateFilter({
    ranges,
    year: year.value,
    month: month.value,
    day: day.value,
    impossible:
      a.impossible ||
      b.impossible ||
      (a.ranges.length > 0 && b.ranges.length > 0 && ranges.length === 0) ||
      year.impossible ||
      month.impossible ||
      day.impossible,
  });
}

/**
 * Answers whether a publication date matches a filter.
 *
 * An entry without a date only matches an empty filter: once the user asked
 * for a date, a row that has none cannot be proven to be in range.
 *
 * @param {string | null | undefined} value Publication date, `YYYY-MM-DD`.
 * @param {DateFilter} [filter] Filter to apply.
 * @returns {boolean} `true` when the date matches.
 */
export function matchesDateFilter(value, filter = createDateFilter()) {
  if (filter.impossible) return false;
  if (isDateFilterEmpty(filter)) return true;
  if (typeof value !== 'string') return false;

  const date = value.trim().slice(0, 10);
  const match = ISO_DATE.exec(date);
  if (match === null) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (filter.year !== null && year !== filter.year) return false;
  if (filter.month !== null && month !== filter.month) return false;
  if (filter.day !== null && day !== filter.day) return false;

  if (filter.ranges.length === 0) return true;

  return filter.ranges.some(
    (range) =>
      (range.from === null || date >= range.from) && (range.to === null || date <= range.to),
  );
}

/**
 * Answers whether a filter restricts anything.
 *
 * @param {DateFilter} filter Filter to inspect.
 * @returns {boolean} `true` when every date matches.
 */
export function isDateFilterEmpty(filter) {
  return (
    !filter.impossible &&
    filter.ranges.length === 0 &&
    filter.year === null &&
    filter.month === null &&
    filter.day === null
  );
}

/**
 * Renders a filter as the expression a user would type.
 *
 * @param {DateFilter} filter Filter to describe.
 * @returns {string} A human readable description.
 */
export function describeDateFilter(filter) {
  if (filter.impossible) return 'never';

  /** @type {string[]} */
  const parts = filter.ranges.map(describeRange);

  if (filter.year !== null) parts.push(`year=${filter.year}`);
  if (filter.month !== null) parts.push(`month=${filter.month}`);
  if (filter.day !== null) parts.push(`day=${filter.day}`);

  return parts.length === 0 ? 'any date' : parts.join(' and ');
}

/**
 * Parses one comma-free range expression.
 *
 * @param {string} text Expression to parse.
 * @returns {DateRange} The range it denotes.
 */
function parseRange(text) {
  const value = text.trim();

  if (value.startsWith('>=')) return { from: startOf(parsePoint(value.slice(2))), to: null };
  if (value.startsWith('<=')) return { from: null, to: endOf(parsePoint(value.slice(2))) };

  if (value.startsWith('>')) {
    return { from: addDays(endOf(parsePoint(value.slice(1))), 1), to: null };
  }

  if (value.startsWith('<')) {
    return { from: null, to: addDays(startOf(parsePoint(value.slice(1))), -1) };
  }

  if (value.includes('..')) {
    const [fromText = '', toText = ''] = value.split('..');
    const from = fromText.trim().length === 0 ? null : startOf(parsePoint(fromText));
    const to = toText.trim().length === 0 ? null : endOf(parsePoint(toText));

    if (from !== null && to !== null && from > to) {
      throw new Error(`parseDateFilter: ${JSON.stringify(value)} starts after it ends.`);
    }

    return { from, to };
  }

  const point = parsePoint(value);
  return { from: startOf(point), to: endOf(point) };
}

/**
 * Parses a year, a year and a month, or a full date.
 *
 * @param {string} text Text to parse.
 * @returns {{ year: number; month: number | null; day: number | null }} The parts.
 */
function parsePoint(text) {
  const value = text.trim().replace(/\//g, '-');
  const match = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?(?:[T ].*)?$/.exec(value);

  if (match === null) {
    throw new Error(
      `parseDateFilter: ${JSON.stringify(text)} is not a date (use YYYY, YYYY-MM or YYYY-MM-DD).`,
    );
  }

  const year = Number(match[1]);
  const month = match[2] === undefined ? null : Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);

  if (month !== null && (month < 1 || month > 12)) {
    throw new Error(`parseDateFilter: ${JSON.stringify(text)} has no month ${month}.`);
  }

  if (day !== null) {
    const last = daysInMonth(year, month ?? 1);

    if (day < 1 || day > last) {
      throw new Error(`parseDateFilter: ${JSON.stringify(text)} is not a real date.`);
    }
  }

  return { year, month, day };
}

/**
 * First day a point covers.
 *
 * @param {{ year: number; month: number | null; day: number | null }} point Point to resolve.
 * @returns {string} The first day, `YYYY-MM-DD`.
 */
function startOf(point) {
  return formatDate(point.year, point.month ?? 1, point.day ?? 1);
}

/**
 * Last day a point covers.
 *
 * @param {{ year: number; month: number | null; day: number | null }} point Point to resolve.
 * @returns {string} The last day, `YYYY-MM-DD`.
 */
function endOf(point) {
  const month = point.month ?? 12;
  return formatDate(point.year, month, point.day ?? daysInMonth(point.year, month));
}

/**
 * Days in a month.
 *
 * @param {number} year Four-digit year.
 * @param {number} month Month, `1`-`12`.
 * @returns {number} Number of days.
 */
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Formats a date as `YYYY-MM-DD`.
 *
 * @param {number} year Year.
 * @param {number} month Month, `1`-`12`.
 * @param {number} day Day of the month.
 * @returns {string} The formatted date.
 */
function formatDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Adds a number of days to an ISO date.
 *
 * @param {string} date Date to start from.
 * @param {number} days Days to add (may be negative).
 * @returns {string} The new date, `YYYY-MM-DD`.
 */
function addDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Validates and normalises one range.
 *
 * @param {DateRange} range Range to normalise.
 * @returns {DateRange} A fresh range.
 */
function normalizeRange(range) {
  if (range === null || typeof range !== 'object') {
    throw new TypeError('createDateFilter: every range must be an object.');
  }

  const from = range.from ?? null;
  const to = range.to ?? null;

  if (from !== null) assertIsoDate(from, 'from');
  if (to !== null) assertIsoDate(to, 'to');

  if (from !== null && to !== null && from > to) {
    throw new Error(`createDateFilter: ${from} is after ${to}.`);
  }

  return { from, to };
}

/**
 * Validates a `YYYY-MM-DD` string.
 *
 * @param {unknown} value Value to check.
 * @param {string} name Name of the field, used in the error.
 * @returns {void}
 */
function assertIsoDate(value, name) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    throw new Error(`createDateFilter: ${name} must be a YYYY-MM-DD date.`);
  }
}

/**
 * Validates an optional integer component.
 *
 * @param {unknown} value Value to check.
 * @param {string} name Name of the component, used in the error.
 * @param {number} min Smallest accepted value.
 * @param {number} max Largest accepted value.
 * @returns {number | null} The component, or `null` when unset.
 */
function normalizeComponent(value, name, min, max) {
  if (value === null || value === undefined || value === '') return null;

  const number = typeof value === 'number' ? value : Number(value);

  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`createDateFilter: ${name} must be an integer between ${min} and ${max}.`);
  }

  return number;
}

/**
 * Combines two optional components with AND.
 *
 * @param {number | null} left First component.
 * @param {number | null} right Second component.
 * @returns {{ value: number | null; impossible: boolean }} The combined component.
 */
function combineComponent(left, right) {
  if (left === null) return { value: right, impossible: false };
  if (right === null) return { value: left, impossible: false };

  return { value: left, impossible: left !== right };
}

/**
 * Intersects two range unions.
 *
 * @param {DateRange[]} left First union.
 * @param {DateRange[]} right Second union.
 * @returns {DateRange[]} The ranges present in both.
 */
function intersectRanges(left, right) {
  if (left.length === 0) return right.map((range) => ({ ...range }));
  if (right.length === 0) return left.map((range) => ({ ...range }));

  /** @type {DateRange[]} */
  const result = [];

  for (const a of left) {
    for (const b of right) {
      const from = maxNullable(a.from, b.from);
      const to = minNullable(a.to, b.to);

      if (from !== null && to !== null && from > to) continue;

      result.push({ from, to });
    }
  }

  return result;
}

/**
 * @param {string | null} left First bound.
 * @param {string | null} right Second bound.
 * @returns {string | null} The larger bound.
 */
function maxNullable(left, right) {
  if (left === null) return right;
  if (right === null) return left;
  return left > right ? left : right;
}

/**
 * @param {string | null} left First bound.
 * @param {string | null} right Second bound.
 * @returns {string | null} The smaller bound.
 */
function minNullable(left, right) {
  if (left === null) return right;
  if (right === null) return left;
  return left < right ? left : right;
}

/**
 * Describes one range.
 *
 * @param {DateRange} range Range to describe.
 * @returns {string} The description.
 */
function describeRange(range) {
  if (range.from !== null && range.to !== null) {
    return range.from === range.to ? range.from : `${range.from}..${range.to}`;
  }

  if (range.from !== null) return `>=${range.from}`;
  if (range.to !== null) return `<=${range.to}`;

  return 'any date';
}
