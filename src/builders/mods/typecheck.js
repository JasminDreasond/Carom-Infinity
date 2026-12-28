import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { coerceTree } from '#builders/utils/coerce.js';
import { checkTypes, walkJson } from '#builders/utils/typecheck.js';

/**
 * Type-checks the JSON produced from `.red` mods against the ambient interfaces
 * in `src/types/`.
 *
 * A mod is stored as text, so `12` is still the string `"12"`. Every document
 * is run through the same {@link coerceTree} the builders use before it is
 * written back, which is what makes a mod and a `dump/data` entry directly
 * comparable.
 *
 * The check itself is delegated to {@link checkTypes}, the same engine the
 * build uses, so a mod and the installation are validated the same way.
 *
 * @module mods/typecheck
 */

/**
 * Suffix of an editable mod entry -> TypeScript type of the document.
 *
 * `mods extract --editable` writes every Reflexive document as
 * `<original name>.<original ext>.json`, so the suffix is the extension of the
 * game file the document came from. The longest match wins, which is what makes
 * `.achievement.txt` beat a bare `.txt`.
 *
 * @type {Readonly<Record<string, string>>} Suffix to interface name.
 */
export const MOD_TYPES = Object.freeze({
  '.sequence': 'ReflexiveObject',
  '.frame': 'ReflexiveObject',
  '.brickstylesheet': 'BrickStyle',
  '.powerup': 'PowerUp',
  '.background': 'Background',
  '.pgen': 'ParticleGenerator',
  '.foo': 'FrameOverlay',
  '.jwindowskin': 'WindowSkin',
  '.playershipstylesheet.txt': 'Ship',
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
});

/** Suffixes, longest first, so `.achievement.txt` wins over `.txt`. */
const SUFFIXES = Object.keys(MOD_TYPES).sort((a, b) => b.length - a.length);

/**
 * Returns the TypeScript type of an editable mod entry, or `undefined` when the
 * file is not a Reflexive document (a copied binary, for example).
 *
 * @param {string} name Path of the file, relative to the extraction root.
 * @returns {string | undefined} Interface name, or `undefined` when not a document.
 */
export function modTypeOf(name) {
  if (!name.toLowerCase().endsWith('.json')) return undefined;

  const withoutJson = name.slice(0, -'.json'.length).toLowerCase();
  const suffix = SUFFIXES.find((candidate) => withoutJson.endsWith(candidate));

  return suffix === undefined ? undefined : MOD_TYPES[suffix];
}

/**
 * Groups every JSON file below `root` by the TypeScript type of its document.
 *
 * The files are rewritten in place with their numbers coerced, so the caller can
 * import them directly.
 *
 * @param {string} root Directory that holds the extracted mod.
 * @returns {Map<string, string[]>} TypeScript type -> absolute paths.
 */
export function groupByType(root) {
  /**
   * TypeScript type -> absolute paths of its documents.
   *
   * @type {Map<string, string[]>}
   */
  const groups = new Map();

  for (const file of walkJson(root)) {
    const type = modTypeOf(file);
    if (type === undefined) continue;

    // Coerce in place: the file is already a throw-away copy, and rewriting it
    // keeps the module importable without a second temporary tree.
    const tree = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify(coerceTree(tree)), 'utf8');

    const list = groups.get(type) ?? [];
    list.push(file);
    groups.set(type, list);
  }

  return groups;
}

/**
 * Type-checks a directory the user owns, without touching it.
 *
 * `extract` and `pack` work on a real folder, so the documents are copied to a
 * temporary tree before {@link groupByType} coerces them. The copy is removed
 * whatever the outcome.
 *
 * @param {string} root Directory that holds the editable mod.
 * @param {{ outDir?: string; typesDir: string; cwd: string }} options
 *   Forwarded to {@link checkTypes}. The generated modules always go to the
 *   temporary tree this function creates, never to `options.outDir`.
 * @returns {import('#builders/utils/typecheck.js').TypeCheckResult} Outcome of `tsc`.
 */
export function validateModDirectory(root, options) {
  const workDir = mkdtempSync(join(tmpdir(), 'carom-mod-types-'));

  try {
    const copy = join(workDir, 'files');
    cpSync(root, copy, { recursive: true });

    return checkModTypes(copy, { ...options, outDir: join(workDir, 'types') });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Type-checks every Reflexive document below `root` against `src/types/`.
 *
 * The files are coerced **in place**, so `root` must be a throw-away copy.
 *
 * @param {string} root Directory that holds the extracted mod.
 * @param {{ outDir?: string; typesDir: string; cwd: string }} options
 *   `outDir` receives the generated modules (a temp folder when omitted),
 *   `typesDir` is the `src/types` folder and `cwd` is where `tsc` runs.
 * @returns {import('#builders/utils/typecheck.js').TypeCheckResult} Outcome of `tsc`.
 */
export function checkModTypes(root, options) {
  const groups = [...groupByType(root)].map(([type, files]) => ({
    label: type,
    type,
    files,
  }));

  return checkTypes(groups, options);
}
