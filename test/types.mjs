#!/usr/bin/env node
/**
 * Type-checks the JSON the project produces against the ambient interfaces in
 * `src/types/`.
 *
 * Two sources are supported:
 *
 * - **`dump/data/`** (always) — the output of `npm run build`.
 * - **`.red` mods** (`--mods`) — every archive of the installation is unpacked
 *   with `mods extract --editable` into `temp/types-mods/` and the resulting
 *   Reflexive documents are checked too.
 *
 * Both go through the same engine the build uses (`src/builders/utils/typecheck.js`),
 * so a document is validated the same way whether it came from the installation
 * or from a community archive.
 *
 * @module test/types
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';
import { extractMod, findMods } from '../src/builders/mods/mods.js';
import { groupByType } from '../src/builders/mods/typecheck.js';
import { checkTypes, groupDumpByType } from '../src/builders/utils/typecheck.js';
import { c, glyph, printField, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = join(ROOT, 'dump/data');
/** Scratch folders, unique per process so two suites can run at once. */
const OUT = join(ROOT, `temp/types-${process.pid}`);
const MODS_OUT = join(ROOT, `temp/types-mods-${process.pid}`);

/**
 * Unpacks every `.red` of the installation into `MODS_OUT` and returns the
 * files grouped by TypeScript type.
 *
 * @returns {Promise<{ groups: Map<string, string[]>; archives: number }>}
 */
async function extractMods() {
  /** @type {Map<string, string[]>} */
  const groups = new Map();

  let gameDir;
  try {
    gameDir = resolveConfig({}).gameDir;
  } catch {
    return { groups, archives: 0 };
  }

  if (!existsSync(gameDir)) return { groups, archives: 0 };

  rmSync(MODS_OUT, { recursive: true, force: true });
  mkdirSync(MODS_OUT, { recursive: true });

  const archives = findMods(gameDir);
  let extracted = 0;

  for (const archive of archives) {
    const name = archive.slice(archive.lastIndexOf('/') + 1).replace(/\.red$/i, '');
    const target = join(MODS_OUT, name);

    try {
      await extractMod(archive, target, { editable: true });
      extracted += 1;
    } catch {
      // 0-byte placeholders and other non-ZIP files are expected.
      continue;
    }

    for (const [type, files] of groupByType(target)) {
      const list = groups.get(type) ?? [];
      list.push(...files);
      groups.set(type, list);
    }
  }

  return { groups, archives: extracted };
}

/**
 * @typedef {object} TypeCheckOptions
 * @property {boolean} [mods] Also check every `.red` archive of the installation.
 * @property {string[]} [only] Only check the folders whose name is listed here.
 */

/**
 * @param {TypeCheckOptions} [options]
 * @returns {Promise<{ title: string; passed: number; failed: number; elapsed: number }>}
 */
export async function run(options = {}) {
  const started = performance.now();
  printSection('types', 'JSON output against the ambient interfaces in src/types');

  if (!existsSync(DATA)) {
    console.log(
      `  ${c.red(glyph.fail)} ${c.red('dump/data not found, run `npm run build` first')}`,
    );
    return { title: 'types', passed: 0, failed: 1, elapsed: 0 };
  }

  const only = new Set((options.only ?? []).map((name) => name.toLowerCase()));
  const wanted = (/** @type {string} */ name) => only.size === 0 || only.has(name.toLowerCase());

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  /** @type {string[]} */
  const failures = [];

  // ----- dump/data ---------------------------------------------------------
  const dumpGroups = groupDumpByType(DATA).filter((group) => wanted(group.label));
  let assertions = 0;

  if (dumpGroups.length > 0) {
    const result = checkTypes(dumpGroups, {
      outDir: join(OUT, 'dump'),
      typesDir: join(ROOT, 'src/types'),
      cwd: ROOT,
    });

    assertions += result.files;
    failures.push(...result.errors);
  }

  // ----- .red mods (opt-in) ------------------------------------------------
  let modArchives = 0;
  if (options.mods === true) {
    const { groups, archives } = await extractMods();
    modArchives = archives;

    const modGroups = [...groups]
      .filter(([type]) => wanted(type))
      .map(([type, files]) => ({ label: `mods-${type}`, type, files }));

    if (modGroups.length > 0) {
      const result = checkTypes(modGroups, {
        outDir: join(OUT, 'mods'),
        typesDir: join(ROOT, 'src/types'),
        cwd: ROOT,
      });

      assertions += result.files;
      failures.push(...result.errors);
    }
  }

  for (const failure of failures) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
  }

  const elapsed = performance.now() - started;
  printField('folders', `${dumpGroups.length} mapped`);
  if (options.mods === true) {
    printField('mods', `${modArchives} archive(s) unpacked`);
  }
  printField('files', `${assertions} JSON file(s) checked`);
  printResult({ passed: failures.length === 0 ? assertions : 0, failed: failures.length, elapsed });

  // The scratch folders are per process, so they are removed here instead of
  // being reused by the next run.
  rmSync(OUT, { recursive: true, force: true });
  rmSync(MODS_OUT, { recursive: true, force: true });

  return {
    title: 'types',
    passed: failures.length === 0 ? assertions : 0,
    failed: failures.length,
    elapsed,
  };
}

// Allow running this file directly:
//
//   node test/types.mjs                       # dump/data only
//   node test/types.mjs --mods                # also every .red of the install
//   node test/types.mjs --only=sprites,ships  # only these folders
//
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const only = process.argv
    .filter((arg) => arg.startsWith('--only='))
    .flatMap((arg) => arg.slice('--only='.length).split(','))
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  const result = await run({ mods: process.argv.includes('--mods'), only });
  process.exit(result.failed > 0 ? 1 : 0);
}
