#!/usr/bin/env node
/**
 * Exercises the catalog schema and its validator.
 *
 * The catalog is the only document the CLI reads from the network, so the
 * contract is checked from both ends:
 *
 * 1. **The schema itself** — every field has a unique key, a known type and a
 *    description, and the required lists agree with the `required` flags.
 * 2. **The validator** — a well-formed document passes, and every class of
 *    corruption (missing field, wrong type, duplicate id, unknown column) is
 *    reported with the right severity.
 *
 * The fixture is built in memory, so the check runs everywhere, with or without
 * a game installation.
 *
 * @module test/catalog-schema
 */
import { fileURLToPath } from 'node:url';

import {
  CATALOG_COLUMN_NAMES,
  CATALOG_COLUMN_SCHEMA,
  CATALOG_HEADER_KEYS,
  CATALOG_HEADER_SCHEMA,
  OPTIONAL_COLUMN_NAMES,
  REQUIRED_COLUMN_NAMES,
  REQUIRED_HEADER_KEYS,
  describeSchema,
  formatIssues,
  validateCatalog,
  validateColumns,
  validateEntry,
  validateHeaderFields,
} from '../src/builders/catalog/schema.js';
import { parseCatalog } from '../src/builders/utils/catalog.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/** Field types the validator knows how to check. */
const FIELD_TYPES = new Set([
  'string',
  'text',
  'integer',
  'number',
  'url',
  'date',
  'flag',
  'list',
  'id-list',
]);

/** A minimal, valid catalog document. */
const DOCUMENT = [
  'CCatalogWebResponse',
  '{',
  '  Success=1',
  '  SessionID=343882',
  '  Catalog URL=https://example.com/gateway/catalog.php',
  '  Download URL=https://example.com/levels/download.php?File=downloads/raw/',
  '  Submit URL=https://example.com/levels/ri_submitform.php',
  '  Image URL=https://example.com/levels/',
  '  Rate URL=https://example.com/gateway/syncratings.php',
  '  Can Test PreRelease Levels=',
  '  Can Apply Star Tags=',
  '  New Build Message=Go to www.RicochetInfinity.com',
  '}',
  CATALOG_COLUMN_NAMES.join(','),
  [
    '1',
    'Reflexive B Sides',
    '26',
    'Reflexive',
    '2004-04-22',
    '0',
    '2',
    '0',
    '',
    'images/ReflexiveBSides.jpg',
    '4.10638',
    '40635',
    'Bonus rounds',
    'Reflexive;Classic',
    '11.1459',
    '755',
    '11.4505',
    '653',
    '11.2538',
    '647',
    '14576;14577',
  ].join(','),
  '',
].join('\r\n');

/**
 * @param {() => void} fn
 * @returns {string | null} Error message, or `null` when the assertion passed.
 */
function check(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} label
 * @returns {void>
 */
function equal(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(
      `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

/**
 * @param {unknown} value
 * @param {string} label
 * @returns {void}
 */
function truthy(value, label) {
  if (!value) throw new Error(`${label}: expected a truthy value, got ${JSON.stringify(value)}`);
}

/**
 * @param {string} text
 * @returns {import('../src/builders/catalog/schema.js').CatalogValidationResult}
 */
function validate(text) {
  return validateCatalog(parseCatalog(text));
}

/**
 * @param {string} from
 * @param {string} to
 * @returns {string}
 */
function replace(from, to) {
  if (!DOCUMENT.includes(from)) throw new Error(`fixture does not contain ${JSON.stringify(from)}`);
  return DOCUMENT.replace(from, to);
}

/**
 * @returns {Array<[string, () => void]>}
 */
function schemaAssertions() {
  return [
    [
      'header keys are unique',
      () => equal(new Set(CATALOG_HEADER_KEYS).size, CATALOG_HEADER_KEYS.length, 'header'),
    ],
    [
      'column names are unique',
      () => equal(new Set(CATALOG_COLUMN_NAMES).size, CATALOG_COLUMN_NAMES.length, 'columns'),
    ],
    [
      'every field has a known type',
      () => {
        for (const field of [...CATALOG_HEADER_SCHEMA, ...CATALOG_COLUMN_SCHEMA]) {
          truthy(FIELD_TYPES.has(field.type), `${field.key} has type ${field.type}`);
        }
      },
    ],
    [
      'every field has a description',
      () => {
        for (const field of [...CATALOG_HEADER_SCHEMA, ...CATALOG_COLUMN_SCHEMA]) {
          truthy(field.description.length > 0, `${field.key} has no description`);
        }
      },
    ],
    [
      'required lists match the flags',
      () => {
        equal(
          REQUIRED_HEADER_KEYS.length,
          CATALOG_HEADER_SCHEMA.filter((field) => field.required).length,
          'header',
        );
        equal(
          REQUIRED_COLUMN_NAMES.length,
          CATALOG_COLUMN_SCHEMA.filter((field) => field.required).length,
          'columns',
        );
      },
    ],
    [
      'required and optional columns partition the schema',
      () =>
        equal(
          REQUIRED_COLUMN_NAMES.length + OPTIONAL_COLUMN_NAMES.length,
          CATALOG_COLUMN_NAMES.length,
          'partition',
        ),
    ],
    [
      'describeSchema() mirrors the exports',
      () => {
        const schema = describeSchema();
        equal(schema.header.length, CATALOG_HEADER_SCHEMA.length, 'header');
        equal(schema.columns.length, CATALOG_COLUMN_SCHEMA.length, 'columns');
      },
    ],
  ];
}

/**
 * @returns {Array<[string, () => void]>}
 */
function validatorAssertions() {
  return [
    [
      'a valid document passes',
      () => {
        const result = validate(DOCUMENT);
        equal(result.ok, true, 'ok');
        equal(result.issues.length, 0, 'issues');
        truthy(result.checked > 0, 'checked');
      },
    ],
    [
      'a missing required header field is an error',
      () => {
        const result = validate(replace('  SessionID=343882\r\n', ''));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'header.SessionID'),
          'header.SessionID',
        );
      },
    ],
    [
      'a malformed URL is an error',
      () => {
        const result = validate(
          replace('Image URL=https://example.com/levels/', 'Image URL=not-a-url'),
        );
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'header.Image URL'),
          'header.Image URL',
        );
      },
    ],
    [
      'an unknown header field is a warning',
      () => {
        const result = validate(replace('  Success=1', '  Success=1\r\n  X-Future=1'));
        equal(result.ok, true, 'ok');
        truthy(
          result.issues.some(
            (issue) => issue.code === 'unknown-field' && issue.severity === 'warning',
          ),
          'unknown-field',
        );
      },
    ],
    [
      'a non-integer id is an error',
      () => {
        const result = validate(replace('1,Reflexive B Sides', 'x,Reflexive B Sides'));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'entries[0].id'),
          'entries[0].id',
        );
      },
    ],
    [
      'a rating outside 0-15 is an error',
      () => {
        const result = validate(replace(',4.10638,', ',99,'));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'entries[0].rating'),
          'entries[0].rating',
        );
      },
    ],
    [
      'a malformed date is an error',
      () => {
        const result = validate(replace('2004-04-22', '22/04/2004'));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'entries[0].date'),
          'entries[0].date',
        );
      },
    ],
    [
      'a malformed id list is an error',
      () => {
        const result = validate(replace('14576;14577', '14576;x'));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.path === 'entries[0].also_like'),
          'entries[0].also_like',
        );
      },
    ],
    [
      'a duplicated id is an error',
      () => {
        const row = DOCUMENT.split('\r\n').at(-2);
        const result = validate(`${DOCUMENT.replace(/\r\n$/, '')}\r\n${row}\r\n`);
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.code === 'duplicate-id'),
          'duplicate-id',
        );
      },
    ],
    [
      'a missing required column is an error',
      () => {
        const result = validate(DOCUMENT.replace('id,name,rounds,', 'name,rounds,'));
        equal(result.ok, false, 'ok');
        truthy(
          result.issues.some((issue) => issue.code === 'missing-column'),
          'missing-column',
        );
      },
    ],
    [
      'an unknown column is a warning',
      () => {
        // Appended at the end, so every known column keeps its value.
        const document = DOCUMENT.replace(
          `${CATALOG_COLUMN_NAMES.join(',')}\r\n`,
          `${CATALOG_COLUMN_NAMES.join(',')},future\r\n`,
        ).replace('14576;14577\r\n', '14576;14577,1\r\n');

        const result = validate(document);
        equal(result.ok, true, 'ok');
        truthy(
          result.issues.some((issue) => issue.code === 'unknown-column'),
          'unknown-column',
        );
      },
    ],
    [
      'formatIssues() renders every issue',
      () => {
        const result = validate(replace('1,Reflexive B Sides', 'x,Reflexive B Sides'));
        const lines = formatIssues(result);
        equal(lines.length, result.issues.length, 'lines');
        truthy(lines[0].includes('entries[0].id'), 'path');
      },
    ],
    [
      'validateHeaderFields() works on its own',
      () => {
        const issues = [];
        const checked = validateHeaderFields({ Success: '1' }, issues);
        equal(checked, 1, 'checked');
        truthy(
          issues.some((issue) => issue.code === 'missing-field'),
          'missing-field',
        );
      },
    ],
    [
      'validateColumns() works on its own',
      () => {
        const issues = [];
        validateColumns(['id', 'name'], issues);
        truthy(
          issues.some((issue) => issue.code === 'missing-column'),
          'missing-column',
        );
      },
    ],
    [
      'validateEntry() works on its own',
      () => {
        const issues = [];
        const checked = validateEntry(
          { id: 'x', name: 'A', rounds: '1', gameversion: '2' },
          0,
          issues,
        );
        equal(checked, 4, 'checked');
        truthy(
          issues.some((issue) => issue.path === 'entries[0].id'),
          'entries[0].id',
        );
      },
    ],
    [
      'validateCatalog() rejects a non-catalog',
      () => {
        let threw = false;
        try {
          // @ts-expect-error -- deliberately invalid.
          validateCatalog(null);
        } catch {
          threw = true;
        }
        equal(threw, true, 'threw');
      },
    ],
  ];
}

export async function run() {
  const started = performance.now();
  printSection('catalog-schema', 'schema and validator of the level catalog');

  const assertions = [...schemaAssertions(), ...validatorAssertions()];
  let passed = 0;
  let failed = 0;

  for (const [label, assertion] of assertions) {
    const error = check(assertion);

    if (error === null) {
      passed += 1;
      continue;
    }

    failed += 1;
    console.log(`  ${c.red(glyph.fail)} ${c.red(`${label}: ${error}`)}`);
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'catalog-schema', passed, failed, elapsed };
}

// Allow running this file directly (`node test/catalog-schema.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
