import { readFile } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';

import { blogger } from '../../logger.js';
import { fileExists, stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { ricochetToJson } from '../utils/ricochet.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 */

const QUEST_FILES = [
  'Ricochet Infinity.Quest.txt',
  'Episode 2.Quest.txt',
  'Other Adventures.Quest.txt',
];

/**
 * Level pack extensions, lower-cased. They all share the same container:
 *
 * - `.RicochetI` — a standard level pack (`CRoundSetUserMade`);
 * - `.Ricochet` — a single round (`CBrickLayout`);
 * - `.RicochetLW` — a level pack exported by the Lost Worlds editor.
 */
const LEVEL_EXTENSIONS = ['.ricocheti', '.ricochet', '.ricochetlw'];

/**
 * @param {string} value
 * @returns {string}
 */
function slugify(value) {
  return value
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/**
 * Returns the rounds declared by a level file, in file order.
 *
 * A `.RicochetI` file wraps them in a `Round List`; a bare `.Ricochet` file is
 * a single `CBrickLayout` round.
 *
 * @param {any} object
 * @returns {any[]}
 */
export function extractRounds(object) {
  if (object === null || typeof object !== 'object') return [];
  if (object.__class__ === 'CBrickLayout') return [object];

  const list = object['Round List']?.Round;
  if (list === undefined) return [];

  return Array.isArray(list) ? list : [list];
}

/**
 * @param {BuildConfig} config
 * @returns {Promise<QuestAndLevelsResult>}
 * @throws {TypeError} When `config` is not a valid build configuration.
 */
export async function buildQuestsAndLevels(config) {
  if (config === null || typeof config !== 'object') {
    throw new TypeError('buildQuestsAndLevels: "config" must be a BuildConfig object.');
  }
  if (typeof config.assetsDir !== 'string' || config.assetsDir.length === 0) {
    throw new TypeError('buildQuestsAndLevels: "config.assetsDir" must be a non-empty string.');
  }
  if (typeof config.outDir !== 'string' || config.outDir.length === 0) {
    throw new TypeError('buildQuestsAndLevels: "config.outDir" must be a non-empty string.');
  }

  const roundsRoot = join(config.assetsDir, 'Resources', 'Rounds');

  // ----- Quests -------------------------------------------------------------
  /** @type {Record<string, Quest>} */
  const quests = {};

  for (const questFile of QUEST_FILES) {
    const questPath = join(roundsRoot, questFile);
    if (!(await fileExists(questPath))) continue;

    const buffer = await readFile(questPath);
    quests[questFile] = /** @type {Quest} */ (ricochetToJson(buffer, questFile));
  }

  // ----- Level packs --------------------------------------------------------
  /** @type {Array<[string, string]>} */
  const levelFiles = [];

  for (const fullPath of walkFiles(roundsRoot)) {
    const lower = fullPath.toLowerCase();
    if (!LEVEL_EXTENSIONS.some((extension) => lower.endsWith(extension))) continue;
    const relative = `Rounds/${toPosixRelative(roundsRoot, fullPath)}`;
    levelFiles.push([stripExtension(relative), fullPath]);
  }

  // The retail game keeps its own level packs (including the `.RicochetLW`
  // exports from the Lost Worlds editor) next to `data.dat`, outside the
  // extracted assets. They share the same container, so scan that folder too.
  const gameRoundsRoot = join(config.gameDir, 'Rounds');
  for (const fullPath of walkFiles(gameRoundsRoot)) {
    const lower = fullPath.toLowerCase();
    if (!LEVEL_EXTENSIONS.some((extension) => lower.endsWith(extension))) continue;
    const relative = `Rounds/${toPosixRelative(gameRoundsRoot, fullPath)}`;
    levelFiles.push([stripExtension(relative), fullPath]);
  }

  /** @type {LevelPackSummary[]} */
  const packs = [];
  /** @type {Record<string, LevelPack>} */
  const levels = {};

  for (const [levelKey, fullPath] of levelFiles) {
    const slug = slugify(levelKey);
    const buffer = await readFile(fullPath);

    // `ricochetToJson` decodes both the compressed container and the plain
    // text flavour, so the raw tree below is exactly what the game reads.
    const object = /** @type {Record<string, any>} */ (ricochetToJson(buffer, basename(fullPath)));
    const rounds = extractRounds(object);

    // One file per pack, named after its slug (e.g. `levels/<slug>.json`).
    // The raw tree is kept verbatim, so every original key and value survives.
    levels[slug] = /** @type {LevelPack} */ (object);

    packs.push({
      key: levelKey,
      slug,
      name: basename(fullPath, extname(fullPath)),
      author: object?.Author ?? '',
      description: object?.Description ?? '',
      roundCount: rounds.length,
      roundNames: rounds.map((round, index) => round?.['Display Name'] || `Round ${index + 1}`),
    });
  }

  const totalRounds = packs.reduce((sum, pack) => sum + pack.roundCount, 0);
  blogger.log(`Parsed ${packs.length} level packs (${totalRounds} total rounds).`);

  // `_quests` and `_packs` are indexes, not level packs: the leading
  // underscore keeps them apart from the per-pack files (and out of the item
  // count) while a single folder still holds everything the level browser needs.
  return { ...levels, _quests: quests, _packs: packs };
}
