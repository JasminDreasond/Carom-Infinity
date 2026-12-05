import fs from 'node:fs/promises';
import path from 'node:path';

import { blogger } from '../../logger.js';
import { fileExists, stripExtension, toPosixRelative, walkFiles } from '../utils/fs-utils.js';
import { parseReflexiveObjectText } from '../utils/reflexive.js';

/**
 * @typedef {import('../config.js').BuildConfig} BuildConfig
 * @typedef {import('../../types/quest.js').RawQuest} RawQuest
 * @typedef {import('../../types/level.js').RawLevelFile} RawLevelFile
 * @typedef {import('../../types/level.js').RawRound} RawRound
 * @typedef {import('../../types/level.js').RawBrick} RawBrick
 */

/**
 * @typedef {object} RoundBrick
 * @property {number} id
 * @property {string} class
 * @property {string} name
 * @property {number} x
 * @property {number} y
 * @property {string} style
 * @property {number} scaleX
 * @property {number} scaleY
 * @property {number} rotate
 * @property {number[]} tint
 * @property {Record<string, unknown> | null} plugins
 * @property {Record<string, unknown>} extra
 */

/**
 * @typedef {object} Round
 * @property {number} index
 * @property {string} name
 * @property {string} author
 * @property {string[]} notes
 * @property {string} source
 * @property {string} background
 * @property {string} canvasColor
 * @property {string} blankColor
 * @property {RoundBrick[]} bricks
 */

/**
 * @typedef {object} LevelPack
 * @property {string} key
 * @property {string} slug
 * @property {string} name
 * @property {string} author
 * @property {string} description
 * @property {number} roundCount
 * @property {Round[]} rounds
 */

/**
 * @typedef {object} Planet
 * @property {string} name
 * @property {string} description
 * @property {string} roundSet
 * @property {string} slug
 * @property {number} difficulty
 * @property {string} smallImage
 * @property {string} medImage
 * @property {string} largeImage
 * @property {string[]} environments
 */

/**
 * @typedef {object} Quest
 * @property {string} file
 * @property {number} questId
 * @property {string} description
 * @property {string} image
 * @property {Planet[]} planets
 */

/**
 * @typedef {object} QuestAndLevelsResult
 * @property {Quest[]} quests
 * @property {Array<Omit<LevelPack, 'rounds'> & { roundNames: string[] }>} packs
 */

const QUEST_FILES = [
  'Ricochet Infinity.Quest.txt',
  'Episode 2.Quest.txt',
  'Other Adventures.Quest.txt',
];

const BRICK_RESERVED_KEYS = new Set([
  '__class__',
  'Brick Position',
  'Style Sheet',
  'Scale X',
  'Scale Y',
  'Rotate',
  'Tint',
  'PlugIns',
  'Name',
]);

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
 * @param {RawBrick} brick
 * @param {number} index
 * @returns {RoundBrick}
 */
function parseRoundBrick(brick, index) {
  const position = String(brick['Brick Position'] ?? '0,0');
  const [positionX, positionY] = position.includes(',')
    ? position
        .split(',')
        .slice(0, 2)
        .map((value) => Number.parseFloat(value.trim()))
    : [0, 0];

  const tintRaw = String(brick.Tint ?? '255,255,255');
  const tint = tintRaw.includes(',')
    ? tintRaw
        .split(',')
        .slice(0, 3)
        .map((value) => Number.parseInt(value.trim(), 10))
    : [255, 255, 255];

  /** @type {Record<string, unknown>} */
  const extra = {};
  for (const [key, value] of Object.entries(brick)) {
    if (!BRICK_RESERVED_KEYS.has(key)) extra[key] = value;
  }

  return {
    id: Number.parseInt(brick['Brick ID'] ?? String(index), 10),
    class: brick.__class__ ?? 'CBrickNormal',
    name: brick.Name ?? '',
    x: positionX,
    y: positionY,
    style: brick['Style Sheet'] ?? '',
    scaleX: Number.parseFloat(brick['Scale X'] ?? '1') || 1.0,
    scaleY: Number.parseFloat(brick['Scale Y'] ?? '1') || 1.0,
    rotate: Number.parseFloat(brick.Rotate ?? '0') || 0.0,
    tint,
    plugins: brick.PlugIns ?? null,
    extra,
  };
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

  const roundsRoot = path.join(config.assetsDir, 'Resources', 'Rounds');
  const levelsOut = path.join(config.outDir, 'data', 'levels');
  await fs.mkdir(levelsOut, { recursive: true });

  // ----- Quests -------------------------------------------------------------
  /** @type {Quest[]} */
  const quests = [];

  for (const questFile of QUEST_FILES) {
    const questPath = path.join(roundsRoot, questFile);
    if (!(await fileExists(questPath))) continue;

    const text = await fs.readFile(questPath, 'latin1');
    const quest = /** @type {RawQuest} */ (/** @type {unknown} */ (parseReflexiveObjectText(text)));

    let planetsRaw = quest.Planets?.Planet ?? [];
    if (!Array.isArray(planetsRaw)) planetsRaw = [planetsRaw];

    /** @type {Planet[]} */
    const planets = planetsRaw.map((planet) => {
      const roundSet = String(planet['Round Set'] ?? '');
      let environments = planet.Environments?.Environment ?? [];
      if (!Array.isArray(environments)) environments = [environments];

      return {
        name: planet['Display Name'] ?? '',
        description: planet.Description ?? '',
        roundSet,
        slug: slugify(roundSet),
        difficulty: Number.parseInt(planet.Difficulty ?? '1', 10) || 1,
        smallImage: planet['Small Planet Image'] ?? '',
        medImage: planet['Medium Planet Image'] ?? '',
        largeImage: planet['Large Planet Image'] ?? '',
        environments,
      };
    });

    quests.push({
      file: questFile,
      questId: Number.parseInt(quest['Quest ID'] ?? '0', 10) || 0,
      description: quest.Description ?? '',
      image: quest['Quest Image'] ?? '',
      planets,
    });
  }

  // ----- Level packs --------------------------------------------------------
  /** @type {Array<[string, string]>} */
  const levelFiles = [];

  for (const fullPath of walkFiles(roundsRoot)) {
    const lower = fullPath.toLowerCase();
    if (!lower.endsWith('.ricocheti') && !lower.endsWith('.ricochet')) continue;
    const relative = `Rounds/${toPosixRelative(roundsRoot, fullPath)}`;
    levelFiles.push([stripExtension(relative), fullPath]);
  }

  const examplesPath = path.join(config.gameDir, 'Rounds', 'Examples.RicochetI');
  if (await fileExists(examplesPath)) {
    levelFiles.push(['Rounds/Examples', examplesPath]);
  }

  /** @type {QuestAndLevelsResult['packs']} */
  const packs = [];

  for (const [levelKey, fullPath] of levelFiles) {
    const slug = slugify(levelKey);
    const text = await fs.readFile(fullPath, 'latin1');
    const object = /** @type {RawLevelFile} */ (/** @type {unknown} */ (parseReflexiveObjectText(text)));

    /** @type {RawRound[]} */
    let roundsRaw;
    /** @type {string} */
    let author;
    /** @type {string} */
    let description;

    if (object.__class__ === 'CBrickLayout') {
      roundsRaw = [object];
      author = object.Author ?? 'Reflexive';
      description = object['Note 1'] ?? '';
    } else {
      const rawList = object['Round List']?.Round ?? [];
      roundsRaw = Array.isArray(rawList) ? rawList : [rawList];
      author = object.Author ?? 'Reflexive';
      description = object.Description ?? '';
    }

    /** @type {Round[]} */
    const rounds = roundsRaw
      .filter((round) => round !== null && typeof round === 'object')
      .map((round, roundIndex) => {
        const rawBricks = round.Bricks?.Brick ?? [];
        const bricksList = Array.isArray(rawBricks) ? rawBricks : [rawBricks];

        /** @type {RoundBrick[]} */
        const bricks = [];
        for (const brick of bricksList) {
          if (brick === null || typeof brick !== 'object') continue;
          bricks.push(parseRoundBrick(brick, bricks.length));
        }

        /** @type {string[]} */
        const notes = [];
        for (let i = 1; i <= 5; i += 1) {
          const note = round[`Note ${i}`];
          if (note) notes.push(note);
        }

        return {
          index: roundIndex,
          name: round['Display Name'] ?? `Round ${roundIndex + 1}`,
          author: round.Author ?? author,
          notes,
          source: round.Source ?? '',
          background: round['Background Type'] ?? 'Environments/Alien Vista/AlienVista',
          canvasColor: round['Canvas Color'] ?? '0,0,0',
          blankColor: round['Blank Background Color'] ?? '0,0,0',
          bricks,
        };
      });

    /** @type {LevelPack} */
    const packData = {
      key: levelKey,
      slug,
      name: path.basename(fullPath, path.extname(fullPath)),
      author,
      description,
      roundCount: rounds.length,
      rounds,
    };

    await fs.writeFile(path.join(levelsOut, `${slug}.json`), JSON.stringify(packData), 'utf8');

    packs.push({
      key: levelKey,
      slug,
      name: packData.name,
      author,
      description,
      roundCount: rounds.length,
      roundNames: rounds.map((round) => round.name),
    });
  }

  const totalRounds = packs.reduce((sum, pack) => sum + pack.roundCount, 0);
  blogger.log(`Parsed ${packs.length} level packs (${totalRounds} total rounds).`);

  return { quests, packs };
}
