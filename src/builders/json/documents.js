import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { blogger, logInfo } from '#utils/logger.js';
import { toPosixRelative, walkFiles } from '#builders/utils/fs-utils.js';
import { decodeDocument } from '#builders/utils/document.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
 */

/**
 * One Reflexive text format handled by the catch-all builder.
 *
 * @typedef {object} DocumentType
 * @property {string} name Builder name (also the `--only` value).
 * @property {DocumentTypeName} dir Folder (under `data/`) that receives one JSON file per entry.
 * @property {string[]} aliases Alternate builder names.
 * @property {string[]} suffixes Lower-case file suffixes handled by this type.
 * @property {string} [rootClass] Keep only documents whose root class matches.
 * @property {string[]} [roots] Folders (relative to `assets`) to scan. Defaults to `['Resources']`.
 * @property {string} label Human readable label used in the log line.
 */

/**
 * Every Reflexive text format that is not modelled by a dedicated builder is
 * exposed through this table: the file is parsed with
 * {@link parseReflexiveObjectText} and emitted verbatim as JSON, keyed by its
 * path relative to the `Resources/` folder.
 *
 * The `dir` of every entry is a key of `DocumentTypeMap` (see
 * `src/types/documents.d.ts`), so the interface that describes the JSON of a
 * folder is one lookup away from the builder that writes it.
 *
 * @type {DocumentType[]}
 */
export const DOCUMENT_TYPES = [
  {
    name: 'particle-systems',
    dir: 'particle_systems',
    aliases: ['particlesystem', 'particle-system'],
    suffixes: ['.particlesystem.txt'],
    label: '.ParticleSystem',
  },
  {
    name: 'overlays',
    dir: 'overlays',
    aliases: ['foo', 'frame-overlays'],
    suffixes: ['.foo'],
    label: '.foo frame overlay',
  },
  {
    name: 'particles',
    dir: 'particles',
    aliases: ['pgen', 'particle-generators'],
    suffixes: ['.pgen'],
    label: '.PGen particle generator',
  },
  {
    name: 'window-skins',
    dir: 'window_skins',
    aliases: ['skins', 'jwindowskins'],
    suffixes: ['.jwindowskin'],
    label: '.JWindowSkin theme',
  },
  {
    name: 'achievements',
    dir: 'achievements',
    aliases: ['achievement'],
    suffixes: ['.achievement.txt'],
    label: '.Achievement',
  },
  {
    name: 'mascot',
    dir: 'mascot_animations',
    aliases: ['animations', 'mascot-animations'],
    suffixes: ['.animation.txt'],
    label: '.Animation',
  },
  {
    name: 'audio-groups',
    dir: 'audio_groups',
    aliases: ['sound-groups'],
    suffixes: ['.audio.txt'],
    label: '.Audio sound group',
  },
  {
    name: 'game-types',
    dir: 'game_types',
    aliases: ['gametypes'],
    suffixes: ['.gametype.txt'],
    label: '.GameType',
  },
  {
    name: 'tutorials',
    dir: 'tutorials',
    aliases: ['tutorial'],
    suffixes: ['.tutorial.txt'],
    label: '.Tutorial',
  },
  {
    name: 'ship-controls',
    dir: 'ship_controls',
    aliases: ['ship-control-methods'],
    suffixes: ['.shipcontrolmethod.txt'],
    label: '.ShipControlMethod',
  },
  {
    name: 'ui-options',
    dir: 'ui_options',
    aliases: ['objects', 'object-options'],
    suffixes: ['.object.txt'],
    label: '.Object options',
  },
  {
    name: 'textures',
    dir: 'textures',
    aliases: ['texture', 'frames'],
    suffixes: ['.txt'],
    rootClass: 'CStandAloneFrame',
    roots: ['Resources', 'Interface'],
    label: 'CStandAloneFrame texture',
  },
  {
    name: 'modules',
    dir: 'modules',
    aliases: ['module-info'],
    suffixes: ['.modinfo', '.moddb'],
    label: 'module info',
  },
];

/**
 * Matches the overlay documents that drive the splash screens shown while the
 * game boots (company logo, publisher logo, ...).
 *
 * The exact set of splash screens depends on where the game was bought: the
 * retail, Steam and GOG builds ship different logos and even different casing
 * (`Splash Screens/CompanyLogo` vs `splash screens/companylogo`), so the match
 * is case-insensitive and never assumes a fixed list.
 */
const SPLASH_OVERLAY = /^splash screens\//i;

/**
 * Logs which splash screens the current installation ships with.
 *
 * @param {string[]} keys Overlay keys collected from the manifest.
 * @returns {void}
 */
function reportSplashScreens(keys) {
  const list = keys.filter((key) => SPLASH_OVERLAY.test(key)).sort((a, b) => a.localeCompare(b));

  if (list.length === 0) {
    logInfo('No splash screen overlays found (this build has no `Splash Screens/` entries).');
    return;
  }
  logInfo(
    `Found ${list.length} splash screen overlay(s): ${list.join(', ')}. ` +
      'Their names and casing change between platforms and storefronts.',
  );
}

/**
 * Finds the document type registered under a name or alias.
 *
 * @param {string} name Builder name or alias.
 * @returns {DocumentType | undefined} The matching type, if any.
 */
export function findDocumentType(name) {
  const wanted = name.toLowerCase();
  return DOCUMENT_TYPES.find((type) => type.name === wanted || type.aliases.includes(wanted));
}

/**
 * Parses every document matching `type` and returns a lookup table keyed by the
 * path relative to `Resources/`, using the original casing from disk.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {DocumentType} type Document type to scan for.
 * @returns {Promise<Record<string, ReflexiveDocument>>} Documents keyed by relative path.
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildDocuments(config, type) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError(`buildDocuments(${type.name}): "config" must be a BuildConfig object.`);
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError(
      `buildDocuments(${type.name}): "config.assetsDir" must be a non-empty string.`,
    );
  }

  // Some documents (e.g. `Interface/Textures/*.txt`) live next to `Resources/`
  // instead of inside it, so allow each type to opt into extra scan roots.
  const roots = (type.roots ?? ['Resources']).map((root) => ({
    dir: join(config.assetsDir, root),
    prefix: root === 'Resources' ? '' : `${root}/`,
  }));

  /**
   * Documents keyed by their path relative to `Resources/`.
   *
   * @type {Record<string, ReflexiveDocument>}
   */
  const documents = {};
  let count = 0;

  for (const { dir, prefix } of roots) {
    for (const fullPath of walkFiles(dir)) {
      const lower = fullPath.toLowerCase();
      const suffix = type.suffixes.find((candidate) => lower.endsWith(candidate));
      if (suffix === undefined) continue;

      const relative = `${prefix}${toPosixRelative(dir, fullPath)}`;
      const key = relative.slice(0, relative.length - suffix.length);

      const text = await readFile(fullPath, 'latin1');
      const data = /** @type {ReflexiveObject} */ (
        decodeDocument('reflexive', text, { label: fullPath })
      );

      if (data === null || typeof data !== 'object' || Object.keys(data).length === 0) continue;

      const rootClass = typeof data.__class__ === 'string' ? data.__class__ : '';
      if (type.rootClass !== undefined && rootClass !== type.rootClass) continue;

      /**
       * Document wrapper stored in the manifest.
       *
       * @type {ReflexiveDocument}
       */
      const entry = { key, class: rootClass, path: relative, data };

      documents[key] = entry;
      count += 1;
    }
  }

  blogger.log(`Parsed ${count} ${type.label} definitions.`);

  if (type.name === 'overlays') {
    reportSplashScreens(Object.keys(documents));
  }

  return documents;
}

/**
 * Builds one builder function per entry of {@link DOCUMENT_TYPES}.
 *
 * @returns {Array<{ name: string, aliases: string[], dir: string, run: (config: BuildConfig) => Promise<Record<string, ReflexiveDocument>> }>} One builder per document type.
 */
export function createDocumentBuilders() {
  return DOCUMENT_TYPES.map((type) => ({
    name: type.name,
    aliases: type.aliases,
    dir: type.dir,
    run: (/** @type {BuildConfig} */ config) => buildDocuments(config, type),
    // `entry.path` keeps the original casing of the file on disk, so the JSON
    // is written as `<name><suffix>.json` (e.g. `Brick.ParticleSystem.txt.json`).
    extension: (/** @type {string} */ _key, /** @type {unknown} */ entry) => {
      const value = /** @type {{ path?: unknown } | null | undefined} */ (entry);
      const path = typeof value?.path === 'string' ? value.path : '';
      const suffix = type.suffixes.find((candidate) => path.toLowerCase().endsWith(candidate));
      return suffix === undefined ? '' : path.slice(path.length - suffix.length);
    },
  }));
}
