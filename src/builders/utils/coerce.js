/**
 * Values in the Reflexive text format are untyped: every leaf is a string.
 *
 * The builders keep the parsed tree exactly as it appears in the source file and
 * only convert the values that are unambiguously typed:
 *
 * - `12` / `-1.5` / `1e3` become numbers;
 * - `1, 2, 3` becomes an array of numbers;
 * - everything else is kept verbatim.
 *
 * Object key order is preserved, so the generated JSON follows the order of the
 * original file.
 */

/** Matches a decimal number, with an optional sign and exponent. */
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Rejects values such as `007`, which are identifiers, not numbers. */
const LEADING_ZERO = /^[+-]?0\d/;

/**
 * @param {string} value
 * @returns {boolean}
 */
function isNumeric(value) {
  return NUMBER.test(value) && !LEADING_ZERO.test(value);
}

/**
 * Coerces a single scalar, leaving anything that is not a number untouched.
 *
 * @param {string} value
 * @returns {number | number[] | string}
 */
export function coerceScalar(value) {
  const trimmed = value.trim();
  if (trimmed.length === 0) return value;

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((part) => part.trim());
    return parts.every(isNumeric) ? parts.map(Number) : value;
  }

  return isNumeric(trimmed) ? Number(trimmed) : value;
}

/**
 * Recursively coerces every scalar of a parsed Reflexive tree.
 *
 * @param {unknown} value
 * @returns {any}
 */
export function coerceTree(value) {
  if (Array.isArray(value)) return value.map((item) => coerceTree(item));

  if (value !== null && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = coerceTree(item);
    }
    return result;
  }

  return typeof value === 'string' ? coerceScalar(value) : value;
}
