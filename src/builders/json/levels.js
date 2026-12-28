import { readFile } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';

import { blogger } from '#utils/logger.js';
import {
  fileExists,
  stripExtension,
  toPosixRelative,
  walkFiles,
} from '#builders/utils/fs-utils.js';
import { ricochetToJson } from '#builders/utils/ricochet.js';

/**
 * The resolved build configuration shared by every builder.
 *
 * @typedef {import('#builders/config.js').BuildConfig} BuildConfig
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
 * Turns a display name into a URL-safe slug.
 *
 * @param {string} value Display name.
 * @returns {string} The slug.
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
 * @param {LevelDocument} object Parsed level document.
 * @returns {BrickLayout[]} The rounds it declares.
 */
export function extractRounds(object) {
  if (object === null || typeof object !== 'object') return [];
  if (object.__class__ === 'CBrickLayout') return [object];

  const list = /** @type {LevelPackFile} */ (object)['Round List']?.Round;
  if (list === undefined) return [];

  return Array.isArray(list) ? list : [list];
}

/**
 * Collects the official level paths declared by the quest files, in file order.
 *
 * Every planet points at a `Round Set` (a level file path without extension).
 * Those are the only levels that belong to the campaign, so they are the only
 * ones written to `data/levels/`.
 *
 * @param {Record<string, Quest>} quests Parsed quest files, keyed by name.
 * @returns {string[]} The `Round Set` paths, in file order.
 */
function collectRoundSets(quests) {
  /**
   * Official level paths, in file order.
   *
   * @type {Set<string>}
   */
  const roundSets = new Set();

  for (const quest of Object.values(quests)) {
    const planets = quest.Planets?.Planet;
    const list = Array.isArray(planets) ? planets : planets === undefined ? [] : [planets];

    for (const planet of list) {
      const roundSet = planet?.['Round Set'];
      if (typeof roundSet === 'string' && roundSet.length > 0) roundSets.add(roundSet);
    }
  }

  return [...roundSets];
}

/**
 * Builds the official levels plus the quest and pack indexes.
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @returns {Promise<QuestAndLevelsResult>} Official levels plus the quest indexes.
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
  /**
   * Parsed quest files, keyed by name.
   *
   * @type {Record<string, Quest>}
   */
  const quests = {};

  for (const questFile of QUEST_FILES) {
    const questPath = join(roundsRoot, questFile);
    if (!(await fileExists(questPath))) continue;

    const buffer = await readFile(questPath);
    quests[questFile] = /** @type {Quest} */ (ricochetToJson(buffer, questFile));
  }

  // ----- Official level packs -----------------------------------------------
  // The quest files are the source of truth: every `Round Set` they reference is
  // an official level, and its value is the path the JSON is written to. Any
  // other file (main-menu brick patterns, templates, community packs, ...) is
  // left out of the dump.
  const roundSets = collectRoundSets(quests);

  /**
   * Level path to source file, for every level on disk.
   *
   * @type {Map<string, string>}
   */
  const levelFiles = new Map();
  for (const fullPath of walkFiles(roundsRoot)) {
    const lower = fullPath.toLowerCase();
    if (!LEVEL_EXTENSIONS.some((extension) => lower.endsWith(extension))) continue;
    const relative = `Rounds/${toPosixRelative(roundsRoot, fullPath)}`;
    levelFiles.set(stripExtension(relative), fullPath);
  }

  /**
   * Summaries of the official level packs.
   *
   * @type {LevelPackSummary[]}
   */
  const packs = [];
  /**
   * Official level packs, keyed by their `Round Set`.
   *
   * @type {Record<string, LevelPack>}
   */
  const levels = {};

  for (const roundSet of roundSets) {
    const fullPath = levelFiles.get(roundSet);
    if (fullPath === undefined) {
      blogger.log(`Skipping missing level pack "${roundSet}".`);
      continue;
    }

    const buffer = await readFile(fullPath);

    // `ricochetToJson` decodes both the compressed container and the plain
    // text flavour, so the raw tree below is exactly what the game reads.
    const object = /** @type {LevelDocument} */ (ricochetToJson(buffer, basename(fullPath)));
    const rounds = extractRounds(object);

    // The `Round Set` value is the path of the JSON, so the folder mirrors the
    // quest hierarchy (e.g. `levels/Rounds/Planets STANDARD Pack/<name>.json`).
    levels[roundSet] = /** @type {LevelPack} */ (object);

    const pack = /** @type {LevelPackFile} */ (object);
    packs.push({
      key: roundSet,
      slug: slugify(roundSet),
      extension: extname(fullPath),
      name: basename(fullPath, extname(fullPath)),
      author: String(pack.Author ?? ''),
      description: String(pack.Description ?? ''),
      roundCount: rounds.length,
      roundNames: rounds.map((round, index) =>
        round?.['Display Name'] ? String(round['Display Name']) : `Round ${index + 1}`,
      ),
    });
  }

  const totalRounds = packs.reduce((sum, pack) => sum + pack.roundCount, 0);
  blogger.log(`Parsed ${packs.length} official level packs (${totalRounds} total rounds).`);

  await validateLevelLibraries(config, new Set(roundSets));

  // `_quests` and `_packs` are indexes, not level packs: the leading
  // underscore keeps them apart from the per-pack files (and out of the item
  // count) while a single folder still holds everything the level browser needs.
  return { ...levels, _quests: quests, _packs: packs };
}

/**
 * Validates the level packs the build does not dump.
 *
 * `Resources/Brick Layers.Object.txt` is a full `CRoundSetUserMade` with one
 * round per reusable brick layer; the editor ships it so a level can reference
 * a layer by name. It never reaches `dump/`, but it is still level data, so it
 * goes through the same schema as the campaign: a `CExpressionModulo` in a
 * layer is exactly as broken as one in a round, and it is the only place the
 * retail data uses one.
 *
 * The scan is bounded to the `*.Object.txt` files of `Resources/`, which is
 * where the game keeps them (14 files in a retail installation).
 *
 * @param {BuildConfig} config The resolved build configuration.
 * @param {Set<string>} official `Round Set` paths already validated.
 * @returns {Promise<void>} Resolves once every library was validated.
 */
async function validateLevelLibraries(config, official) {
  const resources = join(config.assetsDir, 'Resources');
  const libraries = walkFiles(resources).filter((file) =>
    file.toLowerCase().endsWith('.object.txt'),
  );

  let validated = 0;

  for (const file of libraries) {
    const buffer = await readFile(file);

    // Only a file that declares a level pack is interesting here; every other
    // `.Object.txt` is an unrelated options document.
    const text = buffer.toString('latin1');
    if (!/^C(RoundSetUserMade|BrickLayout)\b/.test(text)) continue;

    const key = `Resources/${toPosixRelative(resources, file)}`;
    if (official.has(key)) continue;

    ricochetToJson(buffer, basename(file));
    validated += 1;
  }

  if (validated > 0) {
    blogger.log(`Validated ${validated} level library(ies) outside the campaign.`);
  }
}
