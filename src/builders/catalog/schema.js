/**
 * Complete description of the level catalog environment, plus the validator
 * built on top of it.
 *
 * The gateway answers with two independent structures and this module is the
 * single place that knows the shape of both:
 *
 * 1. The **header** — the `Key=Value` block between `{` and `}` (see
 *    [`utils/catalog.js`](../utils/catalog.js)). Every key is described by
 *    {@link CATALOG_HEADER_SCHEMA}.
 * 2. The **body** — a CSV whose first row names the columns. Every column is
 *    described by {@link CATALOG_COLUMN_SCHEMA}.
 *
 * Everything the CLI reads is a `string` (that is what the wire format gives
 * us), so the `type` of a field is the *contract* the value must satisfy, not
 * the JavaScript type it is stored as. {@link validateCatalog} enforces that
 * contract, which is what protects the rest of the project from a server that
 * starts sending something the CLI cannot understand.
 *
 * The ambient interfaces in [`src/types/catalog.d.ts`](../../types/catalog.d.ts)
 * mirror this file; keep the two in sync.
 *
 * @module builders/catalog/schema
 */

/**
 * Kind of value a field holds.
 *
 * - `string` — anything, including the empty string.
 * - `text` — like `string`, but an empty value is suspicious (warning).
 * - `integer` — `^-?\d+$`.
 * - `number` — a finite decimal number.
 * - `url` — an absolute `http(s)` URL.
 * - `date` — `YYYY-MM-DD`.
 * - `flag` — `0`, `1` or the empty string.
 * - `list` — `;`-separated values (may be empty).
 * - `id-list` — `;`-separated integers (may be empty).
 *
 * @typedef {'string' | 'text' | 'integer' | 'number' | 'url' | 'date' | 'flag' | 'list' | 'id-list'} CatalogFieldType Kind of value a field holds.
 */

/**
 * Description of one header or column field.
 *
 * @typedef {object} CatalogFieldSchema
 * @property {string} key Name of the field, exactly as it appears on the wire.
 * @property {CatalogFieldType} type Contract the value must satisfy.
 * @property {boolean} required When `true`, a missing field is an error.
 * @property {string} description One line, shown by `catalog schema`.
 * @property {readonly string[]} [values] Closed set of accepted values.
 * @property {number} [min] Inclusive lower bound (`integer`/`number` only).
 * @property {number} [max] Inclusive upper bound (`integer`/`number` only).
 */

/**
 * Header fields the game understands, in the order the gateway writes them.
 *
 * @type {readonly CatalogFieldSchema[]} The header schema.
 */
export const CATALOG_HEADER_SCHEMA = Object.freeze([
  {
    key: 'Success',
    type: 'flag',
    required: true,
    description: '1 when the request was understood; anything else is a failure.',
    values: Object.freeze(['0', '1']),
  },
  {
    key: 'SessionID',
    type: 'integer',
    required: true,
    description: 'Opaque session token sent back on every write request.',
    min: 0,
  },
  {
    key: 'Catalog URL',
    type: 'url',
    required: true,
    description: 'Where the catalog came from; also the cache key.',
  },
  {
    key: 'Download URL',
    type: 'url',
    required: true,
    description: 'Prefix of a level set download (ends with the raw/ folder).',
  },
  {
    key: 'Submit URL',
    type: 'url',
    required: true,
    description: 'multipart/form-data endpoint that receives a level set.',
  },
  {
    key: 'Image URL',
    type: 'url',
    required: true,
    description: 'Base URL every imageurl column is resolved against.',
  },
  {
    key: 'Rate URL',
    type: 'url',
    required: true,
    description: 'Endpoint that receives the player ratings CSV.',
  },
  {
    key: 'Can Test PreRelease Levels',
    type: 'flag',
    required: false,
    description: 'Feature flag; cached verbatim, empty when unset.',
    values: Object.freeze(['', '0', '1']),
  },
  {
    key: 'Can Apply Star Tags',
    type: 'flag',
    required: false,
    description: 'Feature flag; cached verbatim, empty when unset.',
    values: Object.freeze(['', '0', '1']),
  },
  {
    key: 'New Build Message',
    type: 'string',
    required: false,
    description: 'Shown by the game when it is out of date.',
  },
]);

/**
 * CSV columns of the catalog body, in the order the gateway writes them.
 *
 * @type {readonly CatalogFieldSchema[]} The column schema.
 */
export const CATALOG_COLUMN_SCHEMA = Object.freeze([
  {
    key: 'id',
    type: 'integer',
    required: true,
    description: 'Stable identifier of the level set.',
    min: 1,
  },
  {
    key: 'name',
    type: 'text',
    required: true,
    description: 'Display name; also the file name of the download.',
  },
  {
    key: 'rounds',
    type: 'integer',
    required: true,
    description: 'Number of rounds in the level set.',
    min: 0,
  },
  {
    key: 'author',
    type: 'string',
    required: false,
    description: 'Author of the level set.',
  },
  {
    key: 'date',
    type: 'date',
    required: false,
    description: 'Publication date (YYYY-MM-DD).',
  },
  {
    key: 'featured',
    type: 'flag',
    required: false,
    description: '1 when the level set is featured on the front page.',
    values: Object.freeze(['0', '1']),
  },
  {
    key: 'gameversion',
    type: 'string',
    required: true,
    description: '2 for Lost Worlds, 3 for Ricochet Infinity (picks the extension).',
    values: Object.freeze(['2', '3']),
  },
  {
    key: 'prerelease',
    type: 'flag',
    required: false,
    description: '1 when the level set is a pre-release build.',
    values: Object.freeze(['0', '1']),
  },
  {
    key: 'required_build',
    type: 'string',
    required: false,
    description: 'Minimum game build, when the level set needs one.',
  },
  {
    key: 'imageurl',
    type: 'string',
    required: false,
    description: 'Thumbnail, relative to the Image URL header field.',
  },
  {
    key: 'rating',
    type: 'number',
    required: false,
    description: 'Average rating, 0-15.',
    min: 0,
    max: 15,
  },
  {
    key: 'downloads',
    type: 'integer',
    required: false,
    description: 'Number of downloads.',
    min: 0,
  },
  {
    key: 'description',
    type: 'string',
    required: false,
    description: 'Free-form description (commas are escaped as ";").',
  },
  {
    key: 'tags',
    type: 'list',
    required: false,
    description: 'Semicolon-separated tags.',
  },
  {
    key: 'overall_rating',
    type: 'number',
    required: false,
    description: 'Average overall rating, 0-15.',
    min: 0,
    max: 15,
  },
  {
    key: 'overall_ratings',
    type: 'integer',
    required: false,
    description: 'Number of overall ratings.',
    min: 0,
  },
  {
    key: 'fun_rating',
    type: 'number',
    required: false,
    description: 'Average fun rating, 0-15.',
    min: 0,
    max: 15,
  },
  {
    key: 'fun_ratings',
    type: 'integer',
    required: false,
    description: 'Number of fun ratings.',
    min: 0,
  },
  {
    key: 'graphics_rating',
    type: 'number',
    required: false,
    description: 'Average graphics rating, 0-15.',
    min: 0,
    max: 15,
  },
  {
    key: 'graphics_ratings',
    type: 'integer',
    required: false,
    description: 'Number of graphics ratings.',
    min: 0,
  },
  {
    key: 'also_like',
    type: 'id-list',
    required: false,
    description: 'Semicolon-separated ids of related level sets.',
  },
]);

/** Every header field, in wire order. */
export const CATALOG_HEADER_KEYS = Object.freeze(CATALOG_HEADER_SCHEMA.map((field) => field.key));

/** Every CSV column, in wire order. */
export const CATALOG_COLUMN_NAMES = Object.freeze(CATALOG_COLUMN_SCHEMA.map((field) => field.key));

/** Header fields without which the CLI cannot talk to the server. */
export const REQUIRED_HEADER_KEYS = Object.freeze(
  CATALOG_HEADER_SCHEMA.filter((field) => field.required).map((field) => field.key),
);

/** Columns without which a row is meaningless. */
export const REQUIRED_COLUMN_NAMES = Object.freeze(
  CATALOG_COLUMN_SCHEMA.filter((field) => field.required).map((field) => field.key),
);

/** Columns the gateway may omit. */
export const OPTIONAL_COLUMN_NAMES = Object.freeze(
  CATALOG_COLUMN_SCHEMA.filter((field) => !field.required).map((field) => field.key),
);

/**
 * One problem found while validating a catalog.
 *
 * @typedef {object} CatalogIssue
 * @property {'error' | 'warning'} severity `error` fails the validation.
 * @property {string} code Machine-readable identifier of the problem.
 * @property {string} path Location of the value (`header.SessionID`, `entries[3].rating`).
 * @property {string} message Human readable explanation.
 */

/**
 * Result of validating a catalog.
 *
 * @typedef {object} CatalogValidationResult
 * @property {boolean} ok `true` when no issue has `severity: 'error'`.
 * @property {CatalogIssue[]} issues Every problem found, in document order.
 * @property {number} checked Number of values that were validated.
 * @property {string[]} columns Columns the document actually declared.
 * @property {string[]} headerFields Header fields the document actually declared.
 */

/**
 * Checks whether a string is an integer.
 *
 * @param {string} value Value to test.
 * @returns {boolean} `true` when `value` is an integer.
 */
function isInteger(value) {
  return /^-?\d+$/.test(value);
}

/**
 * Checks whether a string is a finite number.
 *
 * @param {string} value Value to test.
 * @returns {boolean} `true` when `value` is a number.
 */
function isNumber(value) {
  return value.trim().length > 0 && Number.isFinite(Number(value));
}

/**
 * Checks whether a string is a `YYYY-MM-DD` date.
 *
 * @param {string} value Value to test.
 * @returns {boolean} `true` when `value` is a valid date.
 */
function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Checks whether a string is an absolute http(s) URL.
 *
 * @param {string} value Value to test.
 * @returns {boolean} `true` when `value` is a URL.
 */
function isUrl(value) {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Checks whether a string is a `;`-separated list of integers.
 *
 * @param {string} value Value to test.
 * @returns {boolean} `true` when `value` is a list of ids.
 */
function isIdList(value) {
  return value
    .split(';')
    .filter((part) => part.length > 0)
    .every((part) => isInteger(part));
}

/**
 * Checks one value against its schema entry.
 *
 * @param {string} value Value to check.
 * @param {CatalogFieldSchema} field Schema entry to check against.
 * @returns {string | null} Error message, or `null` when the value is valid.
 */
function checkValue(value, field) {
  if (field.values !== undefined && !field.values.includes(value)) {
    const allowed = field.values.map((item) => JSON.stringify(item)).join(', ');
    return `expected one of ${allowed}, got ${JSON.stringify(value)}`;
  }

  switch (field.type) {
    case 'integer':
      if (!isInteger(value)) return `expected an integer, got ${JSON.stringify(value)}`;
      break;
    case 'number':
      if (!isNumber(value)) return `expected a number, got ${JSON.stringify(value)}`;
      break;
    case 'url':
      if (!isUrl(value)) return `expected an absolute http(s) URL, got ${JSON.stringify(value)}`;
      break;
    case 'date':
      if (!isDate(value)) return `expected a YYYY-MM-DD date, got ${JSON.stringify(value)}`;
      break;
    case 'flag':
      if (value !== '' && value !== '0' && value !== '1') {
        return `expected "0" or "1", got ${JSON.stringify(value)}`;
      }
      break;
    case 'id-list':
      if (!isIdList(value)) {
        return `expected a ";"-separated list of ids, got ${JSON.stringify(value)}`;
      }
      break;
    case 'text':
      if (value.length === 0) return 'must not be empty';
      break;
    default:
      break;
  }

  if (field.type === 'integer' || field.type === 'number') {
    const numeric = Number(value);

    if (field.min !== undefined && numeric < field.min) {
      return `must be >= ${field.min}, got ${numeric}`;
    }

    if (field.max !== undefined && numeric > field.max) {
      return `must be <= ${field.max}, got ${numeric}`;
    }
  }

  return null;
}

/**
 * Appends an issue to a list.
 *
 * @param {CatalogIssue[]} issues List to append to.
 * @param {'error' | 'warning'} severity Issue severity.
 * @param {string} code Machine-readable identifier.
 * @param {string} path Location of the value.
 * @param {string} message Human readable explanation.
 * @returns {void}
 */
function push(issues, severity, code, path, message) {
  issues.push({ severity, code, path, message });
}

/**
 * Validates the `Key=Value` block of a catalog.
 *
 * @param {Readonly<Record<string, string>>} fields Header fields, keyed by name.
 * @param {CatalogIssue[]} [issues] Receives every problem found.
 * @returns {number} Number of values that were checked.
 */
export function validateHeaderFields(fields, issues = []) {
  let checked = 0;

  for (const field of CATALOG_HEADER_SCHEMA) {
    const value = fields[field.key];

    if (value === undefined) {
      if (field.required) {
        push(issues, 'error', 'missing-field', `header.${field.key}`, 'required field is missing');
      }

      continue;
    }

    checked += 1;
    const error = checkValue(value, field);

    if (error !== null) {
      push(issues, 'error', 'invalid-field', `header.${field.key}`, error);
    }
  }

  for (const key of Object.keys(fields)) {
    if (CATALOG_HEADER_KEYS.includes(key)) continue;

    push(
      issues,
      'warning',
      'unknown-field',
      `header.${key}`,
      'field is not part of the known catalog header',
    );
  }

  return checked;
}

/**
 * Validates the CSV header of a catalog.
 *
 * @param {readonly string[]} columns Columns declared by the document.
 * @param {CatalogIssue[]} [issues] Receives every problem found.
 * @returns {void} Nothing.
 */
export function validateColumns(columns, issues = []) {
  const declared = new Set(columns);

  for (const name of REQUIRED_COLUMN_NAMES) {
    if (declared.has(name)) continue;
    push(issues, 'error', 'missing-column', `columns.${name}`, 'required column is missing');
  }

  for (const name of columns) {
    if (CATALOG_COLUMN_NAMES.includes(name)) continue;
    push(
      issues,
      'warning',
      'unknown-column',
      `columns.${name}`,
      'column is not part of the schema',
    );
  }
}

/**
 * Validates a single CSV row.
 *
 * @param {Record<string, string>} entry One parsed row.
 * @param {number} index Position of the row, used to build the `path`.
 * @param {CatalogIssue[]} [issues] Receives every problem found.
 * @returns {number} Number of values that were checked.
 */
export function validateEntry(entry, index, issues = []) {
  let checked = 0;

  for (const field of CATALOG_COLUMN_SCHEMA) {
    const value = entry[field.key];

    if (value === undefined) {
      if (field.required) {
        push(
          issues,
          'error',
          'missing-field',
          `entries[${index}].${field.key}`,
          'required value is missing',
        );
      }

      continue;
    }

    checked += 1;

    // An empty optional value is how the gateway encodes "no value".
    if (value.length === 0 && field.type !== 'text') continue;

    const error = checkValue(value, field);

    if (error !== null) {
      push(issues, 'error', 'invalid-value', `entries[${index}].${field.key}`, error);
    }
  }

  return checked;
}

/**
 * Validates a parsed catalog against the schema.
 *
 * The check is intentionally split in two severities:
 *
 * - **error** — the document cannot be trusted (a required field is missing or
 *   has the wrong type, two level sets share an id, …). The CLI refuses to
 *   cache it.
 * - **warning** — the document is usable but the server is telling us something
 *   we do not know about (an extra column, an unknown header field).
 *
 * @param {{ header: { key: string; value: string }[]; columns: string[]; entries: Record<string, string>[] }} catalog Catalog to validate.
 * @param {{ maxIssues?: number }} [options] Validation options.
 * @returns {CatalogValidationResult} The validation result.
 * @throws {TypeError} When `catalog` is not a parsed catalog.
 */
export function validateCatalog(catalog, options = {}) {
  if (catalog === null || typeof catalog !== 'object') {
    throw new TypeError('validateCatalog: "catalog" must be a parsed catalog.');
  }

  if (!Array.isArray(catalog.header) || !Array.isArray(catalog.columns)) {
    throw new TypeError('validateCatalog: "catalog" must have a header and a list of columns.');
  }

  const limit = options.maxIssues ?? Number.POSITIVE_INFINITY;

  /**
   * Issues collected so far.
   *
   * @type {CatalogIssue[]}
   */
  const issues = [];

  /**
   * Header fields, keyed by name.
   *
   * @type {Record<string, string>}
   */
  const fields = {};
  for (const { key, value } of catalog.header) fields[key] = value;

  let checked = validateHeaderFields(fields, issues);
  validateColumns(catalog.columns, issues);

  /**
   * Index of the first entry that used each id.
   *
   * @type {Map<string, number>}
   */
  const seen = new Map();

  for (const [index, entry] of catalog.entries.entries()) {
    checked += validateEntry(entry, index, issues);

    const id = entry.id;

    if (typeof id === 'string' && id.length > 0) {
      const previous = seen.get(id);

      if (previous === undefined) {
        seen.set(id, index);
      } else {
        push(
          issues,
          'error',
          'duplicate-id',
          `entries[${index}].id`,
          `id ${id} is already used by entries[${previous}]`,
        );
      }
    }

    if (issues.length >= limit) break;
  }

  return {
    ok: !issues.some((issue) => issue.severity === 'error'),
    issues: Number.isFinite(limit) ? issues.slice(0, limit) : issues,
    checked,
    columns: [...catalog.columns],
    headerFields: Object.keys(fields),
  };
}

/**
 * Renders a validation result as the lines the CLI prints.
 *
 * @param {CatalogValidationResult} result Result to render.
 * @param {{ max?: number }} [options] How many issues to render (default: 20).
 * @returns {string[]} One line per issue.
 */
export function formatIssues(result, options = {}) {
  const max = options.max ?? 20;

  return result.issues
    .slice(0, max)
    .map((issue) => `${issue.severity === 'error' ? '✖' : '⚠'} ${issue.path}: ${issue.message}`);
}

/**
 * Validates a catalog and throws when it cannot be trusted.
 *
 * Every entry point that materialises a catalog in memory (a fresh download and
 * the on-disk session cache alike) goes through here, so the rest of the CLI can
 * assume the object it receives is well formed.
 *
 * @param {{ header: { key: string; value: string }[]; columns: string[]; entries: Record<string, string>[] }} catalog Catalog to validate.
 * @param {{ source?: string; strict?: boolean; maxIssues?: number }} [options]
 *   `source` names the document in the error message, `strict` promotes the
 *   warnings to errors and `maxIssues` caps how many issues are reported.
 * @returns {CatalogValidationResult} The validation result.
 * @throws {Error} When the catalog has an error (or a warning, in strict mode).
 */
export function assertValidCatalog(catalog, options = {}) {
  const result = validateCatalog(catalog, { maxIssues: options.maxIssues });
  const source = options.source ?? 'catalog';
  const fatal =
    options.strict === true ? result.issues : result.issues.filter((i) => i.severity === 'error');

  if (fatal.length === 0) return result;

  const details = formatIssues({ ...result, issues: fatal }, { max: options.maxIssues ?? 10 });
  const suffix =
    fatal.length > details.length ? `\n  … and ${fatal.length - details.length} more` : '';

  throw new Error(
    `Invalid ${source}: ${fatal.length} schema problem(s) found.\n  ${details.join('\n  ')}${suffix}`,
  );
}

/**
 * Describes the schema, for `catalog schema --json` and for the docs.
 *
 * @returns {{ header: readonly CatalogFieldSchema[]; columns: readonly CatalogFieldSchema[] }} The schema.
 */
export function describeSchema() {
  return { header: CATALOG_HEADER_SCHEMA, columns: CATALOG_COLUMN_SCHEMA };
}
