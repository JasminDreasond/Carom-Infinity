#!/usr/bin/env node
/**
 * Round-trips the level catalog codec.
 *
 * The catalog is the one document the CLI both reads and writes, so the check
 * is a strict one: `parseCatalog()` followed by `serializeCatalog()` must give
 * back the exact same bytes, Windows-1252 encoding included. The fixture is a
 * real capture of the gateway, and the test is skipped when it is not present.
 *
 * @module test/roundtrip-catalog
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  decodeCatalogText,
  encodeCatalogText,
  entryFileName,
  entryImageUrl,
  findEntry,
  getHeader,
  parseCatalog,
  serializeCatalog,
} from '../src/builders/utils/catalog.js';
import { buildRatingsCsv, parseWebResponse } from '../src/builders/catalog/client.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * @param {string} name
 * @returns {string | null} Absolute path of the fixture, or `null`.
 */
function fixture(name) {
  for (const candidate of [join(ROOT, 'test/fixtures', name), join(ROOT, '..', name)]) {
    if (existsSync(candidate)) return candidate;
  }

  return null;
}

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
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export async function run() {
  const started = performance.now();
  printSection('catalog', 'parse → serialize round-trip of the level catalog');

  const path = fixture('ricochet_catalog_example.txt');

  if (path === null) {
    console.log(`  ${c.yellow(glyph.skip)} no catalog fixture found, skipping`);
    return { title: 'catalog', passed: 0, failed: 0, elapsed: 0 };
  }

  const original = readFileSync(path);
  const text = decodeCatalogText(original);
  const catalog = parseCatalog(text);

  /** @type {Array<[string, () => void]>} */
  const assertions = [
    ['class name', () => equal(catalog.class, 'CCatalogWebResponse', 'class')],
    ['level set count', () => equal(catalog.entries.length, 4769, 'entries')],
    ['column count', () => equal(catalog.columns.length, 21, 'columns')],
    [
      'SessionID',
      () => equal(getHeader(catalog, 'SessionID'), '343882', 'SessionID'),
    ],
    [
      'download URL',
      () =>
        equal(
          getHeader(catalog, 'Download URL')?.endsWith('/download.php?File=downloads/raw/'),
          true,
          'Download URL',
        ),
    ],
    [
      'first entry',
      () => equal(catalog.entries[0].name, 'Reflexive B Sides', 'name'),
    ],
    [
      'level set file name',
      () => equal(entryFileName(catalog.entries[0]), 'Reflexive B Sides.RicochetLW', 'file'),
    ],
    [
      'image URL',
      () =>
        equal(
          entryImageUrl(catalog, catalog.entries[0])?.endsWith('/images/ReflexiveBSides.jpg'),
          true,
          'image',
        ),
    ],
    ['lookup by name', () => equal(findEntry(catalog, 'auto mania')?.id, '2', 'id')],
    [
      'serialize is lossless',
      () => equal(serializeCatalog(catalog), text, 'text'),
    ],
    [
      'encode is lossless',
      () => equal(Buffer.compare(encodeCatalogText(serializeCatalog(catalog)), original), 0, 'bytes'),
    ],
    [
      'ratings CSV header',
      () =>
        equal(
          buildRatingsCsv([{ playerName: 'A', levelSetName: 'B', overall: 10 }]).split('\n')[0],
          'player_name,roundset_name,overall_rating,fun_rating,graphics_rating,tags,percent_complete',
          'header',
        ),
    ],
    [
      'ratings CSV row',
      () =>
        equal(
          buildRatingsCsv([
            { playerName: 'A', levelSetName: 'B', overall: 10, fun: 9, graphics: 8, tags: ['X'] },
          ]).split('\n')[1],
          'A,B,10,9,8,X,100',
          'row',
        ),
    ],
    [
      'submit response',
      () =>
        equal(
          parseWebResponse('CWebResponse\n{\n  SessionID=1\n  Success=0\n  ErrorMessage=Nope\n}\n')
            .error,
          'Nope',
          'error',
        ),
    ],
  ];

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

  return { title: 'catalog', passed, failed, elapsed };
}

// Allow running this file directly (`node test/roundtrip-catalog.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
