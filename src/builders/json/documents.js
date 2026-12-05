import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

/**
 * @typedef {object} DocumentType
 * @property {string} name Builder name (also the `--only` value).
 * @property {string} file Output JSON file name.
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
 * @type {DocumentType[]}
 */
export const DOCUMENT_TYPES = [
  {
    name: 'particle-systems',
    file: 'particle_systems.json',
    aliases: ['particlesystem', 'particle-system'],
    suffixes: ['.particlesystem.txt'],
    label: '.ParticleSystem',
  },
  {
    name: 'overlays',
    file: 'overlays.json',
    aliases: ['foo', 'frame-overlays'],
    suffixes: ['.foo'],
    label: '.foo frame overlay',
  },
  {
    name: 'particles',
    file: 'particles.json',
    aliases: ['pgen', 'particle-generators'],
    suffixes: ['.pgen'],
    label: '.PGen particle generator',
  },
  {
    name: 'window-skins',
    file: 'window_skins.json',
    aliases: ['skins', 'jwindowskins'],
    suffixes: ['.jwindowskin'],
    label: '.JWindowSkin theme',
  },
  {
    name: 'achievements',
    file: 'achievements.json',
    aliases: ['achievement'],
    suffixes: ['.achievement.txt'],
    label: '.Achievement',
  },
  {
    name: 'mascot',
    file: 'mascot_animations.json',
    aliases: ['animations', 'mascot-animations'],
    suffixes: ['.animation.txt'],
    label: '.Animation',
  },
  {
    name: 'audio-groups',
    file: 'audio_groups.json',
    aliases: ['sound-groups'],
    suffixes: ['.audio.txt'],
    label: '.Audio sound group',
  },
  {
    name: 'fonts',
    file: 'fonts.json',
    aliases: ['font'],
    suffixes: ['.font.txt'],
    label: '.font',
  },
  {
    name: 'game-types',
    file: 'game_types.json',
    aliases: ['gametypes'],
    suffixes: ['.gametype.txt'],
    label: '.GameType',
  },
  {
    name: 'tutorials',
    file: 'tutorials.json',
    aliases: ['tutorial'],
    suffixes: ['.tutorial.txt'],
    label: '.Tutorial',
  },
  {
    name: 'ship-controls',
    file: 'ship_controls.json',
    aliases: ['ship-control-methods'],
    suffixes: ['.shipcontrolmethod.txt'],
    label: '.ShipControlMethod',
  },
  {
    name: 'ui-options',
    file: 'ui_options.json',
    aliases: ['objects', 'object-options'],
    suffixes: ['.object.txt'],
    label: '.Object options',
  },
  {
    name: 'textures',
    file: 'textures.json',
    aliases: ['texture', 'frames'],
    suffixes: ['.txt'],
    rootClass: 'CStandAloneFrame',
    roots: ['Resources', 'Interface'],
    label: 'CStandAloneFrame texture',
  },
  {
    name: 'modules',
    file: 'modules.json',
    aliases: ['module-info'],
    suffixes: ['.modinfo', '.moddb'],
    label: 'module info',
  },
];

/**
 * @param {string} name
 * @returns {DocumentType | undefined}
 */
export function findDocumentType(name) {
  const wanted = name.toLowerCase();
  return DOCUMENT_TYPES.find((type) => type.name === wanted || type.aliases.includes(wanted));
}

/**
 * Parses every document matching `type` and returns a lookup table keyed by the
 * path relative to `Resources/` (both original casing and lower-case).
 *
 * @param {BuildConfig} config
 * @param {DocumentType} type
 * @returns {Promise<Record<string, ReflexiveDocument>>}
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

  const resourcesRoot = path.join(config.assetsDir, 'Resources');

  // Some documents (e.g. `Interface/Textures/*.txt`) live next to `Resources/`
  // instead of inside it, so allow each type to opt into extra scan roots.
  const roots = (type.roots ?? ['Resources']).map((root) => ({
    dir: path.join(config.assetsDir, root),
    prefix: root === 'Resources' ? '' : `${root}/`,
  }));

  /** @type {Record<string, ReflexiveDocument>} */
  const documents = {};
  let count = 0;

  for (const { dir, prefix } of roots) {
    for (const fullPath of walkFiles(dir)) {
      const lower = fullPath.toLowerCase();
      const suffix = type.suffixes.find((candidate) => lower.endsWith(candidate));
      if (suffix === undefined) continue;

      const relative = `${prefix}${toPosixRelative(dir, fullPath)}`;
      const key = relative.slice(0, relative.length - suffix.length);

      const text = await fs.readFile(fullPath, 'latin1');
      const data = /** @type {Record<string, any>} */ (parseReflexiveObjectText(text));

      if (data === null || typeof data !== 'object' || Object.keys(data).length === 0) continue;

      const rootClass = typeof data.__class__ === 'string' ? data.__class__ : '';
      if (type.rootClass !== undefined && rootClass !== type.rootClass) continue;

      /** @type {ReflexiveDocument} */
      const entry = { key, class: rootClass, path: relative, data };

      documents[key] = entry;
      documents[key.toLowerCase()] = entry;
      count += 1;
    }
  }

  blogger.log(`Parsed ${count} ${type.label} definitions.`);
  return documents;
}

/**
 * Builds one builder function per entry of {@link DOCUMENT_TYPES}.
 *
 * @returns {Array<{ name: string, aliases: string[], file: string, run: (config: BuildConfig) => Promise<Record<string, ReflexiveDocument>> }>}
 */
export function createDocumentBuilders() {
  return DOCUMENT_TYPES.map((type) => ({
    name: type.name,
    aliases: type.aliases,
    file: type.file,
    run: (/** @type {BuildConfig} */ config) => buildDocuments(config, type),
  }));
}
