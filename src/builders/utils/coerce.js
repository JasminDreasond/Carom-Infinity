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

/** Matches a plain integer, the only shape that can overflow a double. */
const INTEGER = /^[+-]?\d+$/;

/**
 * Reports whether a string is a plain decimal number.
 *
 * @param {string} value Raw scalar value.
 * @returns {boolean} `true` when the value can be coerced safely.
 */
function isNumeric(value) {
  return NUMBER.test(value) && !LEADING_ZERO.test(value);
}

/**
 * Converts a numeric string to a number, unless doing so would lose precision.
 *
 * Some game files (for example the `Start Time` of a saved round) store 64-bit
 * integers that do not fit in a double. Converting them would silently corrupt
 * the value, so they are kept as strings.
 *
 * @param {string} value Raw scalar value.
 * @returns {number | undefined} The number, or `undefined` when it is unsafe.
 */
function toNumber(value) {
  const numeric = Number(value);
  if (INTEGER.test(value) && !Number.isSafeInteger(numeric)) return undefined;
  return numeric;
}

/**
 * Coerces a single scalar, leaving anything that is not a number untouched.
 *
 * @param {string} value Raw scalar value.
 * @returns {number | number[] | string} The coerced value, or the input.
 */
export function coerceScalar(value) {
  const trimmed = value.trim();
  if (trimmed.length === 0) return value;

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((part) => part.trim());
    if (!parts.every(isNumeric)) return value;
    const numbers = parts.map(toNumber);
    return numbers.every((item) => item !== undefined) ? numbers : value;
  }

  if (!isNumeric(trimmed)) return value;
  return toNumber(trimmed) ?? value;
}

/**
 * Recursively coerces every scalar of a parsed Reflexive tree.
 *
 * @param {unknown} value Parsed value to coerce.
 * @returns {ReflexiveValue} The same tree with its scalars coerced.
 */
export function coerceTree(value) {
  if (Array.isArray(value)) return value.map((item) => coerceTree(item));

  if (value !== null && typeof value === 'object') {
    // Opaque binary blocks are kept exactly as parsed so they can be written
    // back byte-for-byte.
    const node = /** @type {ReflexiveObject} */ (value);
    if (Array.isArray(node.__binary__)) return node;

    /**
     * Copy of the object with every value coerced.
     *
     * @type {ReflexiveObject}
     */
    const result = {};
    for (const [key, item] of Object.entries(node)) {
      result[key] = coerceTree(item);
    }
    return result;
  }

  return typeof value === 'string' ? coerceScalar(value) : /** @type {ReflexiveValue} */ (value);
}
