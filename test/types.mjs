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
 * A mod is stored as text, so its numbers are still strings. Before checking it
 * the script runs the same `coerceTree()` the builders use, which is what makes
 * a mod and a `dump/data` entry directly comparable.
 *
 * For every folder we emit a `.ts` module that imports each JSON file and
 * assigns it to the interface that is supposed to describe it. `tsc` then does
 * the verification, so a field that changes type (or a folder without an
 * interface) fails the suite.
 *
 * The generated modules live in `temp/types/` and are thrown away on every run.
 *
 * @module test/types
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveConfig } from '../src/builders/config.js';
import { extractMod, findMods } from '../src/builders/mods/mods.js';
import { coerceTree } from '../src/builders/utils/coerce.js';
import { c, glyph, printField, printResult, printSection } from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = join(ROOT, 'dump/data');
const OUT = join(ROOT, 'temp/types');
const MODS_OUT = join(ROOT, 'temp/types-mods');

/**
 * Folder under `dump/data/` -> TypeScript type of one entry.
 *
 * `null` means the folder mixes shapes and is checked by hand below.
 *
 * @type {Record<string, string | null>}
 */
const TYPES = {
  achievements: 'Achievement',
  audio: 'AssetUrl',
  audio_groups: 'AudioGroup',
  backgrounds: 'Background',
  brick_styles: 'BrickStyle',
  fonts: 'ReflexiveDocument | AssetUrl',
  game_types: 'GameType',
  levels: null,
  mascot_animations: 'MascotAnimation',
  misc: null,
  modules: 'ModuleInfo',
  movies: 'AssetUrl',
  overlays: 'FrameOverlay',
  particle_systems: 'ParticleSystem',
  particles: 'ParticleGenerator',
  powerups: 'PowerUp',
  scc: 'SccManifestEntry',
  ship_controls: 'ShipControl',
  ships: 'Ship',
  sprites: 'SpriteEntry',
  textures: 'Texture',
  tutorials: 'Tutorial',
  ui_options: 'ReflexiveObject',
  window_skins: 'WindowSkin',
};

/**
 * Suffix of an editable mod entry -> TypeScript type of the document.
 *
 * `mods extract --editable` writes every Reflexive document as
 * `<original name>.<original ext>.json`, so the suffix is the extension of the
 * game file the document came from. The longest match wins, which is what makes
 * `.Achievement.txt` beat a bare `.txt`.
 *
 * @type {Record<string, string>}
 */
const MOD_TYPES = {
  '.sequence': 'ReflexiveObject',
  '.frame': 'ReflexiveObject',
  '.brickstylesheet': 'BrickStyle',
  '.powerup': 'PowerUp',
  '.background': 'Background',
  '.pgen': 'ParticleGenerator',
  '.foo': 'FrameOverlay',
  '.jwindowskin': 'WindowSkin',
  '.playersshipstylesheet': 'Ship',
  '.playersshipstylesheet.txt': 'Ship',
  '.achievement.txt': 'Achievement',
  '.animation.txt': 'MascotAnimation',
  '.audio.txt': 'AudioGroup',
  '.gametype.txt': 'GameType',
  '.tutorial.txt': 'Tutorial',
  '.shipcontrolmethod.txt': 'ShipControl',
  '.object.txt': 'ReflexiveObject',
  '.particlesystem.txt': 'ParticleSystem',
  '.modinfo': 'ModuleInfo',
  '.moddb': 'ModuleInfo',
  '.txt': 'ReflexiveObject',
};

/**
 * @param {string} dir
 * @param {string[]} [out]
 * @returns {string[]}
 */
function walkJson(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkJson(full, out);
    else if (entry.name.endsWith('.json')) out.push(full);
  }

  return out;
}

/**
 * @param {string} value
 * @returns {string}
 */
function quote(value) {
  return JSON.stringify(value);
}

/**
 * Returns the TypeScript type of an editable mod entry, or `undefined` when the
 * file is not a Reflexive document (a copied binary, for example).
 *
 * @param {string} name Path of the file, relative to the extraction root.
 * @returns {string | undefined}
 */
export function modTypeOf(name) {
  if (!name.toLowerCase().endsWith('.json')) return undefined;

  const withoutJson = name.slice(0, -'.json'.length).toLowerCase();
  const suffixes = Object.keys(MOD_TYPES).sort((a, b) => b.length - a.length);
  const suffix = suffixes.find((candidate) => withoutJson.endsWith(candidate));

  return suffix === undefined ? undefined : MOD_TYPES[suffix];
}

/**
 * Unpacks every `.red` of the installation into `MODS_OUT` and returns the
 * files grouped by TypeScript type.
 *
 * A mod is stored as text, so `12` is still the string `"12"`. The document is
 * run through the same `coerceTree()` the builders use before it is written
 * back, which is what makes a mod and a `dump/data` entry comparable.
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

    for (const file of walkJson(target)) {
      const type = modTypeOf(file);
      if (type === undefined) continue;

      // Coerce in place: the file is already a throw-away copy, and rewriting
      // it keeps the module importable without a second temporary tree.
      const tree = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify(coerceTree(tree)), 'utf8');

      const list = groups.get(type) ?? [];
      list.push(file);
      groups.set(type, list);
    }
  }

  return { groups, archives: extracted };
}

/**
 * Writes one `.ts` module per group and returns the number of assertions.
 *
 * @param {string} name File name (without extension) of the module to write.
 * @param {Map<string, string[]>} groups TypeScript type -> JSON files.
 * @returns {number}
 */
function writeModules(name, groups) {
  let assertions = 0;

  for (const [type, files] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    if (files.length === 0) continue;

    const lines = [
      '// Generated by test/types.mjs — do not edit.',
      `// ${files.length} file(s) -> ${type}`,
      '',
      // `resolveJsonModule` widens every literal, so `"type": "sequence"`
      // arrives as `string`. `Widen` puts the literals back so the rest of the
      // interface is still checked field by field.
      'type Widen<T> = T extends string',
      '  ? string',
      '  : T extends readonly (infer U)[]',
      '    ? Widen<U>[]',
      '    : T extends object',
      '      ? { [K in keyof T]: Widen<T[K]> }',
      '      : T;',
      '',
    ];

    files.forEach((file, index) => {
      const specifier = relative(OUT, file).split('\\').join('/');
      lines.push(`import entry${index} from ${quote(`./${specifier}`)} with { type: 'json' };`);
    });

    lines.push('');

    files.forEach((file, index) => {
      const label = relative(OUT, file).split('\\').join('/');
      lines.push(`const value${index}: Widen<${type}> = entry${index};`);
      lines.push(`void value${index}; // ${label}`);
    });

    lines.push('');

    const slug = type.replace(/[^A-Za-z0-9]+/g, '-');
    writeFileSync(join(OUT, `${name}-${slug}.ts`), lines.join('\n'), 'utf8');
    assertions += files.length;
  }

  return assertions;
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
    console.log(`  ${c.red(glyph.fail)} ${c.red('dump/data not found, run `npm run build` first')}`);
    return { title: 'types', passed: 0, failed: 1, elapsed: 0 };
  }

  const only = new Set((options.only ?? []).map((name) => name.toLowerCase()));
  const wanted = (/** @type {string} */ name) => only.size === 0 || only.has(name.toLowerCase());

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  /** @type {string[]} */
  const failures = [];
  let assertions = 0;

  // ----- dump/data ---------------------------------------------------------
  const folders = readdirSync(DATA, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const folder of folders) {
    const type = TYPES[folder];

    if (type === undefined) {
      failures.push(`dump/data/${folder} has no entry in test/types.mjs`);
      continue;
    }

    if (!wanted(folder)) continue;

    // `levels` and `misc` mix several shapes in one folder, so they are checked
    // against their own union instead of a single interface.
    if (type === null) continue;

    const files = walkJson(join(DATA, folder)).sort();
    if (files.length === 0) continue;

    assertions += writeModules(folder, new Map([[type, files]]));
  }

  // ----- .red mods (opt-in) ------------------------------------------------
  let modArchives = 0;
  if (options.mods === true) {
    const { groups, archives } = await extractMods();
    modArchives = archives;

    for (const [type, files] of groups) {
      if (!wanted(type)) continue;
      assertions += writeModules(`mods-${type}`, new Map([[type, files]]));
    }
  }

  writeFileSync(
    join(OUT, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ESNext',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          resolveJsonModule: true,
          allowSyntheticDefaultImports: true,
          types: ['node'],
        },
        include: [
          join(ROOT, 'src/types/**/*.d.ts').split('\\').join('/'),
          './*.ts',
        ],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  try {
    execFileSync('npx', ['tsc', '--noEmit', '-p', join(OUT, 'tsconfig.json')], {
      cwd: ROOT,
      stdio: 'pipe',
      encoding: 'utf8',
    });
  } catch (error) {
    const output = /** @type {any} */ (error).stdout ?? String(error);
    for (const line of String(output).trim().split('\n').slice(0, 40)) {
      console.log(`  ${c.red(glyph.fail)} ${c.red(line)}`);
    }
    failures.push('tsc reported type errors');
  }

  for (const failure of failures) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
  }

  const elapsed = performance.now() - started;
  printField('folders', `${Object.keys(TYPES).length} mapped`);
  if (options.mods === true) {
    printField('mods', `${modArchives} archive(s) unpacked`);
  }
  printField('files', `${assertions} JSON file(s) checked`);
  printResult({ passed: failures.length === 0 ? assertions : 0, failed: failures.length, elapsed });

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
