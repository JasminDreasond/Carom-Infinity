/**
 * Per-class validators for every export of `src/data/`.
 *
 * `dump.mjs` proves that each module reads the real dump; this module goes one
 * level deeper and proves that every **class** in `src/data/` behaves, member
 * by member: every getter returns a value of the right shape and every method
 * does what its name says. The validators share one set of fixtures built from
 * the real dump, so a class is only green when it works against the documents
 * the builder actually wrote.
 *
 * The registry is keyed by class name (not by module) because a module can
 * export more than one class and the report should name the class that broke.
 *
 * @module test/lib/classes
 */
import { readFileSync } from 'node:fs';

import { Achievement, AchievementHistory } from '../../src/data/Achievement.js';
import { AudioNode } from '../../src/data/Audio.js';
import { Background, LAYERS } from '../../src/data/Background.js';
import { Ball, BallCatalogue, BALL_PREFIX } from '../../src/data/Ball.js';
import { Brick, isBrick } from '../../src/data/Brick.js';
import { BrickLayout } from '../../src/data/BrickLayout.js';
import { BrickPlugIn } from '../../src/data/BrickPlugIn.js';
import { BrickStyle } from '../../src/data/BrickStyle.js';
import { Catalog, Rating } from '../../src/data/Catalog.js';
import { Cursor, CursorCatalogue, CURSOR_PREFIX } from '../../src/data/Cursor.js';
import { DEFAULT_LEVEL, Difficulty, LEVELS } from '../../src/data/Difficulty.js';
import { LevelBuilder, ScrapBook, Selection } from '../../src/data/Editor.js';
import { Events, GAME_EVENTS } from '../../src/data/Events.js';
import {
  evaluate,
  evaluateBoolean,
  evaluateNumber,
  formatDuration,
  isExpression,
  resolveTarget,
  targetPosition,
} from '../../src/data/Expression.js';
import { FILTER, Frame, Palette, SkinBorder, TRANSFORM } from '../../src/data/Frame.js';
import { FrameSelector } from '../../src/data/FrameSelector.js';
import { Hud, Overlay, overlayKind } from '../../src/data/Hud.js';
import { LevelPack } from '../../src/data/LevelPack.js';
import { Levelset, LevelsetCatalogue } from '../../src/data/Levelset.js';
import { Lottery } from '../../src/data/Lottery.js';
import { Mascot, MascotClip, Tutorial, TutorialHistory } from '../../src/data/Mascot.js';
import { MainMenu } from '../../src/data/MainMenu.js';
import { MusicMixer, MusicMixerData, MusicPicker } from '../../src/data/Music.js';
import { MyStuff } from '../../src/data/MyStuff.js';
import { ParticleDefinition, ParticleGenerator, ParticleSystem } from '../../src/data/Particle.js';
import { PowerUp, PowerUpCatalogue } from '../../src/data/PowerUp.js';
import { GameType, Progression, RoundStats, SuspendedGame } from '../../src/data/Progression.js';
import { Projectile, projectileAngle } from '../../src/data/Projectile.js';
import { Planet, Quest } from '../../src/data/Quest.js';
import { Random } from '../../src/data/Random.js';
import { Scenery } from '../../src/data/Scenery.js';
import { Ship, ShipAccessory, ShipControl } from '../../src/data/Ship.js';
import { ShipSpecialty } from '../../src/data/ShipSpecialty.js';
import { faceAngle, legDuration, orbitAngle, scaleOf } from '../../src/data/Strategy.js';
import { BOARD, BOARD_SIZE, Vector } from '../../src/data/Vector.js';
import { parseCatalog } from '../../src/builders/utils/catalog.js';

/**
 * Throws when `condition` is false.
 *
 * @param {unknown} condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Reads a JSON file.
 *
 * @param {string} path Path to read.
 * @returns {any} The parsed file.
 */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * The class names the report expects, in the order of the task list.
 *
 * @type {readonly string[]}
 */
export const CLASS_NAMES = Object.freeze([
  'Achievement',
  'AchievementHistory',
  'AudioNode',
  'Background',
  'Ball',
  'BallCatalogue',
  'Brick',
  'BrickLayout',
  'BrickPlugIn',
  'BrickStyle',
  'Catalog',
  'Rating',
  'Cursor',
  'CursorCatalogue',
  'Difficulty',
  'Selection',
  'LevelBuilder',
  'ScrapBook',
  'Events',
  'SkinBorder',
  'Frame',
  'Palette',
  'FrameSelector',
  'Overlay',
  'Hud',
  'LevelPack',
  'Levelset',
  'LevelsetCatalogue',
  'Lottery',
  'MainMenu',
  'TutorialHistory',
  'MascotClip',
  'Mascot',
  'Tutorial',
  'MusicMixerData',
  'MusicPicker',
  'MusicMixer',
  'MyStuff',
  'ParticleGenerator',
  'ParticleDefinition',
  'ParticleSystem',
  'PowerUp',
  'PowerUpCatalogue',
  'GameType',
  'SuspendedGame',
  'Progression',
  'RoundStats',
  'Projectile',
  'Planet',
  'Quest',
  'Random',
  'Scenery',
  'Ship',
  'ShipAccessory',
  'ShipControl',
  'ShipSpecialty',
  'Vector',
]);

/**
 * Builds the shared fixtures the class validators read.
 *
 * @param {object} api Helpers exposed by `dump.mjs`.
 * @param {() => Map<string, any>} api.packs The parsed level packs.
 * @param {() => Map<string, Array<Record<string, any>>>} api.graph The level graph by class.
 * @param {(name: string) => Record<string, string>} api.manifest A manifest.
 * @param {(name: string, file: string) => any} api.entry One dump entry.
 * @param {() => any} api.firstRound The first round of the first pack.
 * @returns {Record<string, any>} The fixtures.
 */
export function buildFixtures({ packs, graph, manifest, entry, firstRound }) {
  const allPacks = [...packs().values()];
  const rounds = allPacks.flatMap((pack) => pack.rounds);
  const bricks = rounds.flatMap((round) => round.bricks);
  const round = firstRound();
  const brick = bricks[0];
  const nodes = (name) => graph().get(name) ?? [];
  const node = (name) => {
    const [value] = nodes(name);
    if (value === undefined) throw new Error(`the game has no ${name}`);

    return value;
  };

  const achievements = Object.entries(manifest('achievements')).map(([key, file]) =>
    Achievement.from(entry('achievements', file), key),
  );
  const backgrounds = Object.values(manifest('backgrounds')).map((file) =>
    Background.from(entry('backgrounds', file)),
  );
  const styles = Object.entries(manifest('brick_styles')).map(([key, file]) =>
    BrickStyle.from(entry('brick_styles', file), key),
  );
  const powerUpCatalogue = PowerUpCatalogue.from(
    Object.entries(manifest('powerups')).map(([key, file]) => [key, entry('powerups', file)]),
  );
  const powerUps = powerUpCatalogue.all;
  const ships = Object.values(manifest('ships')).map((file) => Ship.from(entry('ships', file)));
  const shipControls = Object.values(manifest('ship_controls')).map((file) =>
    ShipControl.from(entry('ship_controls', file)),
  );
  const particles = Object.entries(manifest('particles')).map(([key, file]) =>
    ParticleGenerator.from(entry('particles', file), key),
  );
  const tutorials = Object.values(manifest('tutorials')).map((file) =>
    Tutorial.from(entry('tutorials', file)),
  );
  const clips = Object.values(manifest('mascot_animations')).map(
    (file) => new MascotClip(entry('mascot_animations', file)),
  );
  const quests = Object.entries(readJson('dump/data/levels/_quests.json')).map(([key, raw]) =>
    Quest.from(raw, key),
  );
  const gameTypes = Object.values(manifest('game_types')).map((file) =>
    GameType.from(entry('game_types', file)),
  );
  const levelsets = LevelsetCatalogue.from({
    __class__: 'CRoundSetInfoCache',
    'Level Sets': {
      'Level Set': [
        {
          __class__: 'CRoundSetInfoCacheItem',
          'File Name': '1 Main 1 Ricochet Station',
          Author: 'Reflexive',
          Description: '',
          'Total Rounds In Set': 14,
        },
      ],
    },
  });
  const spriteIndex = manifest('sprites');
  const cursors = CursorCatalogue.from(
    Object.keys(spriteIndex),
    new Map(
      Object.keys(spriteIndex)
        .filter((key) => Cursor.from(key) !== undefined)
        .map((key) => [key, entry('sprites', spriteIndex[key])]),
    ),
  );
  // An installation that was never played has no `Stats.dat`, and the API
  // starts from a blank profile: the fixtures do too.
  const profile = manifest('profile');
  const stats = profile.Stats === undefined ? {} : entry('profile', profile.Stats);
  const ranks = Progression.readRanks(entry('ui_options', manifest('ui_options')['Ranks/Ranks']));
  const session = readJson('.carominfinity/cache/catalog-session.json');
  const [capture] = Object.values(session.sessions ?? {});
  const catalog = Catalog.from(parseCatalog(capture.document));

  return {
    allPacks,
    rounds,
    bricks,
    round,
    brick,
    nodes,
    node,
    achievements,
    backgrounds,
    styles,
    powerUpCatalogue,
    powerUps,
    ships,
    shipControls,
    particles,
    tutorials,
    clips,
    quests,
    gameTypes,
    cursors,
    levelsets,
    levelset: levelsets.items[0],
    stats,
    ranks,
    catalog,
  };
}

/**
 * The class validators, keyed by the class they exercise.
 *
 * @type {Record<string, (fixtures: Record<string, any>) => void>}
 */
export const CLASS_VALIDATORS = {
  Achievement(fixtures) {
    const [achievement] = fixtures.achievements;

    assert(achievement.name.length > 0, 'name');
    assert(typeof achievement.description === 'string', 'description');
    assert(typeof achievement.earnedDescription === 'string', 'earnedDescription');
    assert(typeof achievement.lockedImage === 'string', 'lockedImage');
    assert(typeof achievement.earnedImage === 'string', 'earnedImage');
    assert(typeof achievement.isClickable === 'boolean', 'isClickable');
    assert(Number.isFinite(achievement.platformId), 'platformId');
    assert(achievement.isEarned([achievement.name]), 'isEarned(name)');
    assert(!achievement.isEarned([]), 'isEarned(empty)');
    assert(achievement.allows(Difficulty.named('Hard')) === true, 'allows');
    assert(achievement.toString().startsWith('Achievement('), 'toString');
    assert(Achievement.from(undefined).name === '', 'from(undefined)');
  },

  AchievementHistory(fixtures) {
    const [achievement] = fixtures.achievements;
    const history = new AchievementHistory();

    assert(history.earn(achievement) === true, 'earn(new)');
    assert(history.earn(achievement) === false, 'earn(twice)');
    assert(history.count([achievement]) === 1, 'count');
    assert(AchievementHistory.from(undefined).earned.size === 0, 'from(undefined)');
  },

  AudioNode() {
    const node = AudioNode.from({ __class__: 'CAudioSound', Sound: 'a.wav' });

    assert(node.type === 'CAudioSound', 'type');
    assert(node.resolve(new Random('a'))?.sound === 'a.wav', 'resolve');
    assert(node.children.length === 0, 'children');
    assert(
      AudioNode.from({ __class__: 'CAudioSound' }).resolve(new Random('a')) === undefined,
      'silent',
    );
    assert(
      AudioNode.from({ __class__: 'CAudioSound', Sound: '!None.ogg' }).resolve(new Random('a')) ===
        undefined,
      'silent ogg',
    );
    assert(node.toString().startsWith('AudioNode('), 'toString');
    assert(AudioNode.from(undefined).type === '', 'from(undefined)');

    const frequency = AudioNode.from({
      __class__: 'CAudioAdjustFrequency',
      'Pitch Ratio': 2,
      Frequency: { __class__: 'CAudioSound', Sound: 'tone.wav' },
    }).resolve(new Random('a'));

    assert(frequency?.sound === 'tone.wav' && frequency.frequency === 2, 'pitch ratio');

    const volume = AudioNode.from({
      __class__: 'CAudioAdjustVolume',
      Percentage: 0.5,
      Volume: { __class__: 'CAudioSound', Sound: 'quiet.wav' },
    }).resolve(new Random('a'));

    assert(volume?.volume === 0.5, 'volume percentage');

    const randomVolume = AudioNode.from({
      __class__: 'CAudioRandomVolume',
      'Lower Volume Ratio Limit': 0.25,
      'Higher Volume Ratio Limit': 0.25,
      Audio: { __class__: 'CAudioSound', Sound: 'random.wav' },
    }).resolve(new Random('a'));

    assert(randomVolume?.volume === 0.25, 'random volume');

    const shuffled = AudioNode.from({
      __class__: 'CAudioShuffledFromSet',
      'Audio Set': { Audio: ['a.wav', 'b.wav'] },
    });
    const picks = new Set([0, 1].map(() => shuffled.resolve(new Random('shuffle'))?.sound));

    assert(picks.size === 2, 'shuffled set repeats before exhausting the list');

    const set = AudioNode.from({
      __class__: 'CAudioSet',
      'Audio Set': {
        Audio: [
          { __class__: 'CAudioSound', Sound: 'left.wav' },
          { __class__: 'CAudioSound', Sound: 'right.wav' },
        ],
      },
    });

    assert(set.resolveAll(new Random('a')).length === 2, 'set resolveAll');
    assert(set.resolve(new Random('a'))?.sound === 'left.wav', 'set resolve first');

    const series = AudioNode.from({
      __class__: 'CAudioSeriesFromSet',
      'Audio Set': { Audio: ['one.wav', 'two.wav'] },
    });

    assert(series.resolve(new Random('a'))?.sound === 'one.wav', 'series first');
    assert(series.resolve(new Random('a'))?.sound === 'two.wav', 'series second');
    assert(series.resolve(new Random('a'))?.sound === 'one.wav', 'series wraps');

    const randomFrequency = AudioNode.from({
      __class__: 'CAudioRandomFrequency',
      'Lower Pitch Ratio Limit': 0.5,
      'Higher Pitch Ratio Limit': 0.5,
      Audio: { __class__: 'CAudioSound', Sound: 'tone.wav' },
    }).resolve(new Random('a'));

    assert(randomFrequency?.frequency === 0.5, 'random frequency');

    const randomFromSet = AudioNode.from({
      __class__: 'CAudioRandomFromSet',
      'Audio Set': { Audio: ['a.wav'] },
    }).resolve(new Random('a'));

    assert(randomFromSet?.sound === 'a.wav', 'random from set');

    const array = AudioNode.from({
      __class__: 'CAudioArray',
      Audio: [
        { __class__: 'CAudioSound', Sound: 'a.wav' },
        { __class__: 'CAudioSound', Sound: 'b.wav' },
      ],
    });

    assert(array.resolveAll(new Random('a')).length === 2, 'array resolveAll');
  },

  Background(fixtures) {
    const [background] = fixtures.backgrounds;

    assert(typeof background.showsScoreboard === 'boolean', 'showsScoreboard');
    assert(typeof background.drawsShadows === 'boolean', 'drawsShadows');
    assert(typeof background.shadowOffset.x === 'number', 'shadowOffset');
    assert(Array.isArray(background.generators), 'generators');
    assert(Array.isArray(background.spawn(new Random('x'))), 'spawn');
    assert(typeof background.music.tracks.length === 'number', 'music');
    assert(
      background.layer(LAYERS[0]) === undefined || typeof background.layer(LAYERS[0]) === 'string',
      'layer',
    );
    assert(background.toString().startsWith('Background('), 'toString');
    assert(Background.from(undefined).generators.length === 0, 'from(undefined)');
  },

  Ball() {
    const ball = new Ball('Test');

    assert(ball.name === 'Test', 'name');
    assert(ball.sprite === `${BALL_PREFIX}Test`, 'sprite');
    assert(ball.path === `${BALL_PREFIX}Test`, 'path');
    assert(Ball.from(ball.path)?.name === 'Test', 'from');
    assert(Ball.from('nope') === undefined, 'from(stranger)');
    assert(ball.toString() === 'Ball(Test)', 'toString');
  },

  BallCatalogue() {
    const catalogue = new BallCatalogue([new Ball('B'), new Ball('A')]);

    assert(catalogue.size === 2, 'size');
    assert(catalogue.get('A')?.name === 'A', 'get');
    assert(catalogue.all[0].name === 'A', 'all');
    assert(catalogue.add(new Ball('C')) === catalogue, 'add');
    assert(catalogue.size === 3, 'add(size)');
  },

  Brick(fixtures) {
    const raw = structuredClone(fixtures.brick.raw);
    const brick = new Brick(raw, fixtures.brick.layout);

    assert(typeof brick.type === 'string', 'type');
    assert(typeof brick.name === 'string', 'name');
    assert(brick.rename('Renamed') === brick, 'rename');
    assert(brick.position instanceof Vector, 'position');
    assert(brick.moveTo(new Vector(1, 2)) === brick, 'moveTo');
    assert(typeof brick.style === 'string', 'style');
    assert(typeof brick.scaleX === 'number', 'scaleX');
    assert(typeof brick.scaleY === 'number', 'scaleY');
    assert(typeof brick.rotation === 'number', 'rotation');
    assert(Array.isArray(brick.tint), 'tint');
    assert(typeof brick.isBreakableByShip === 'boolean', 'isBreakableByShip');
    assert(typeof brick.isSpawnedByBrickLayer === 'boolean', 'isSpawnedByBrickLayer');
    assert(brick.variable('x') === 0, 'variable');
    assert(brick.setVariable('x', 1) === brick, 'setVariable');
    assert(brick.variable('x') === 1, 'variable(set)');
    assert(isBrick(raw), 'isBrick');
    assert(brick.toString().includes('at'), 'toString');
    void brick.plugins;
  },

  BrickLayout(fixtures) {
    const round = fixtures.round;

    assert(typeof round.name === 'string', 'name');
    assert(typeof round.author === 'string', 'author');
    assert(Array.isArray(round.bricks), 'bricks');
    assert(typeof round.background === 'string', 'background');
    assert(round.scenery instanceof Scenery, 'scenery');
    assert(Array.isArray(round.disallowedPowerUps), 'disallowedPowerUps');
    assert(Array.isArray(round.automaticPowerUps), 'automaticPowerUps');
    assert(typeof round.allowsLevelBreakers === 'boolean', 'allowsLevelBreakers');
    assert(round.size instanceof Vector, 'size');
    assert(round.find('__missing__') === undefined, 'find');
    assert(Array.isArray(round.bricksNamed('__missing__')), 'bricksNamed');
    assert(Array.isArray(round.bricksWithStyle('__missing__')), 'bricksWithStyle');
    assert(Array.isArray(round.bricksOfType('__missing__')), 'bricksOfType');
    assert(Array.isArray(round.bricksInBox(new Vector(), new Vector(1, 1))), 'bricksInBox');
    assert(typeof round.requiredBricks === 'number', 'requiredBricks');
    assert(
      round.evaluate({ __class__: 'CExpressionAdd', 'Operand A': 1, 'Operand B': 2 }) === 3,
      'evaluate',
    );
    assert(
      round.evaluateNumber({ __class__: 'CExpressionAdd', 'Operand A': 1, 'Operand B': 2 }) === 3,
      'evaluateNumber',
    );
    assert(round.positionOf(undefined) instanceof Vector, 'positionOf');
    assert(
      round.positionOf({ __class__: 'CScriptPositionBall' }) instanceof Vector,
      'positionOf(ball)',
    );
    assert(
      round.positionOf({ __class__: 'CScriptPositionPlayerShip' }) instanceof Vector,
      'positionOf(ship)',
    );
    assert(round.ballPosition instanceof Vector, 'ballPosition');
    assert(round.shipPosition instanceof Vector, 'shipPosition');
    void round.pluginsFor(fixtures.brick);
    assert(round.toJSON() === round.raw, 'toJSON');
    assert(Array.isArray(round.list()), 'list');
  },

  BrickPlugIn(fixtures) {
    const brick = fixtures.bricks.find((candidate) => candidate.plugins !== undefined);

    assert(brick !== undefined, 'the game has no brick with a plug-in');
    assert(brick.plugins instanceof BrickPlugIn, 'Brick#plugins is not a BrickPlugIn');

    const tree = new BrickPlugIn(brick.raw.PlugIns, brick);

    assert(typeof tree.type === 'string' && tree.type.length > 0, 'type');
    assert(Array.isArray(tree.children), 'children');
    assert(typeof tree.walk === 'function', 'walk');
    assert(typeof tree.waitSeconds === 'number', 'waitSeconds');
    void tree.condition;
    void tree.message;
    assert(typeof tree.summary === 'string', 'summary');
    assert(typeof tree.context() === 'object', 'context');
    assert(typeof tree.evaluate('Time To Wait') === 'number', 'evaluate');
    void tree.value;
    assert(typeof tree.toString() === 'string', 'toString');

    const nodes = [...tree.walk()];

    assert(nodes.length > 0 && nodes[0] === tree, 'walk does not start at the root');
    assert(
      nodes.every((node) => node instanceof BrickPlugIn),
      'walk yielded something that is not a BrickPlugIn',
    );
  },

  BrickStyle(fixtures) {
    const [style] = fixtures.styles;

    assert(typeof style.type === 'string', 'type');
    assert(typeof style.name === 'string', 'name');
    assert(typeof style.description === 'string', 'description');
    assert(typeof style.score === 'number', 'score');
    assert(typeof style.isNone === 'boolean', 'isNone');
    assert(Array.isArray(style.collision), 'collision');
    assert(typeof style.tutorial === 'string', 'tutorial');
    assert(style.toString().startsWith('BrickStyle('), 'toString');
    assert(BrickStyle.from(undefined).isNone === true, 'from(undefined)');
  },

  Catalog(fixtures) {
    const catalog = fixtures.catalog;
    const [first] = catalog.entries;

    assert(catalog.size > 0, 'size');
    assert(Array.isArray(catalog.search('')), 'search');
    assert(Array.isArray(catalog.sort('name')), 'sort');
    assert(typeof Catalog.stars({ rating: 9 }) === 'number', 'stars');
    assert(Catalog.from(undefined).size === 0, 'from(undefined)');
    assert(typeof catalog.header === 'object', 'header');
    assert(catalog.find(first.id) === first, 'find(id)');
    assert(catalog.find(first.name.toUpperCase()) === first, 'find(name)');
    assert(catalog.find('') === undefined, 'find(empty)');
    assert(first.file.startsWith(first.name), 'file');
    assert(first.url.startsWith('http'), 'url');
    assert(first.image.startsWith('http'), 'image');
    assert(Array.isArray(first.tags), 'tags');
    assert(Catalog.entry({ Name: 'X', gameversion: '2' }).file === 'X.RicochetLW', 'entry');
  },

  Cursor(fixtures) {
    const cursor = fixtures.cursors.default;

    assert(cursor instanceof Cursor, 'default');
    assert(cursor.name === 'MouseCursor', 'name');
    assert(cursor.sprite === 'Interface/MouseCursor', 'sprite');
    assert(cursor.url === 'assets/sprites/Resources/Interface/MouseCursor.png', 'url');
    assert(cursor.frames.length === 1, 'frames');
    assert(cursor.size.width > 0 && cursor.size.height > 0, 'size');
    assert(cursor.hotspot.x >= 0 && cursor.hotspot.y >= 0, 'hotspot');
    assert(cursor.fps > 0, 'fps');
    assert(typeof cursor.wasRLE === 'boolean', 'wasRLE');
    assert(Number.isFinite(cursor.flags), 'flags');
    assert(Number.isFinite(cursor.blitType), 'blitType');
    assert(typeof cursor.codec.blitType === 'string', 'codec');
    assert(Array.isArray(cursor.coordinates), 'coordinates');
    assert(cursor.declaredFrameCount >= cursor.frames.length, 'declaredFrameCount');
    assert(cursor.animated === false, 'animated');
    assert(cursor.frameAt(1) === 0, 'frameAt');
    assert(cursor.toString() === 'Cursor(MouseCursor)', 'toString');
    assert(Cursor.from(cursor.sprite)?.name === cursor.name, 'from');
    assert(Cursor.from('nope') === undefined, 'from(stranger)');

    const animated = fixtures.cursors.all.find((candidate) => candidate.animated);

    assert(animated !== undefined, 'the game has no animated cursor');
    assert(animated.frames.length > 1, 'frames(animated)');
    assert(animated.frameAt(1 / animated.fps) === 1, 'frameAt(second)');
  },

  CursorCatalogue(fixtures) {
    const catalogue = new CursorCatalogue([new Cursor('B'), new Cursor('A')]);

    assert(catalogue.size === 2, 'size');
    assert(catalogue.get('A')?.name === 'A', 'get(name)');
    assert(catalogue.get(`${CURSOR_PREFIX}A`)?.name === 'A', 'get(sprite)');
    assert(catalogue.get('nope') === undefined, 'get(stranger)');
    assert(catalogue.all[0].name === 'A', 'all');
    assert(catalogue.add(new Cursor('C')) === catalogue, 'add');
    assert(catalogue.size === 3, 'add(size)');
    assert(fixtures.cursors.size > 0, 'the dump has no cursor');
    assert(fixtures.cursors.default?.name === 'MouseCursor', 'default');
  },

  Rating() {
    const rating = new Rating('a', 9);

    assert(rating.id === 'a', 'id');
    assert(rating.stars === 5, 'stars');
    assert(rating.toCSV() === 'a,5', 'toCSV');
  },

  Difficulty() {
    const difficulty = Difficulty.from(3);

    assert(difficulty.id === 3, 'id');
    assert(typeof difficulty.name === 'string', 'name');
    assert(typeof difficulty.bonus === 'number', 'bonus');
    assert(typeof difficulty.breaksStreak === 'boolean', 'breaksStreak');
    assert(typeof difficulty.isInsane === 'boolean', 'isInsane');
    assert(difficulty.apply(1000) >= 1000, 'apply');
    assert(difficulty.toString() === difficulty.name, 'toString');
    assert(Difficulty.all.length === LEVELS.length, 'all');
    assert(Difficulty.named('insane').id === 4, 'named');
    assert(Difficulty.from(99).id === DEFAULT_LEVEL.id, 'fallback');
  },

  Selection(fixtures) {
    const selection = new Selection([fixtures.brick]);

    assert(selection.size === 1, 'size');
    assert(selection.isEmpty === false, 'isEmpty');
    assert(typeof selection.bounds.width === 'number', 'bounds');
    assert(selection.center instanceof Vector, 'center');
    assert(selection.add(fixtures.brick) === selection, 'add');
    assert(selection.remove(fixtures.brick) === true, 'remove');
    assert(selection.clear() === selection, 'clear');
    assert(selection.isEmpty === true, 'clear(isEmpty)');
  },

  LevelBuilder(fixtures) {
    const builder = new LevelBuilder(fixtures.round);

    assert(typeof builder.undoDepth === 'number', 'undoDepth');
    assert(typeof builder.canUndo === 'boolean', 'canUndo');
    assert(typeof builder.canRedo === 'boolean', 'canRedo');
    assert(builder.select([fixtures.brick]) === builder, 'select');
    assert(builder.selectByName('__missing__') === builder, 'selectByName');
    assert(builder.selectByStyle('__missing__') === builder, 'selectByStyle');
    assert(typeof builder.moveBy(new Vector(0, 0)) === 'number', 'moveBy');
    void builder.undo();
    void builder.redo();
    assert(typeof builder.rename('x') === 'number', 'rename');
  },

  ScrapBook(fixtures) {
    const book = new ScrapBook();

    assert(book.save('page', [fixtures.brick]) === 1, 'save');
    assert(book.load('page').length === 1, 'load');
    assert(book.names.includes('page'), 'names');
  },

  Events() {
    const events = new Events();
    const off = events.on('x', () => {});
    let once = 0;

    events.once('y', () => (once += 1));
    assert(events.emit('x', 1) === 1, 'emit');
    events.emit('y');
    events.emit('y');
    assert(once === 1, 'once');
    assert(events.drain().length >= 1, 'drain');
    assert(events.drain('x').length === 1, 'drain(name)');
    assert(events.replay([{ name: 'x' }]) === 1, 'replay');
    off();
    events.off('x', () => {});
    events.clear();
    assert(events.drain().length === 0, 'clear');
    assert(typeof GAME_EVENTS.RoundStarted === 'string', 'GAME_EVENTS');
  },

  SkinBorder() {
    const border = SkinBorder.from({ Size: 4, Source: 'x.png' });

    assert(border.size === 4, 'size');
    assert(border.alpha === false, 'alpha');
    assert(border.source === 'x.png', 'source');
    assert(border.slices(10, 10).length === 9, 'slices');
    assert(SkinBorder.from(undefined).slices(10, 10).length === 0, 'from(undefined)');
  },

  Frame() {
    const frame = Frame.solid(10, 10, 'x.png');
    const moved = frame
      .offset(1, 2)
      .rotate(45)
      .scale(2)
      .opacity(0.5)
      .blur(1)
      .tint([1, 2, 3])
      .clip(0, 0, 1, 1);

    assert(frame.width === 10 && frame.height === 10, 'size');
    assert(frame.isProxy === false && moved.isProxy === true, 'isProxy');
    assert(moved.root === frame, 'root');
    assert(moved.depth === 7, 'depth');
    assert(moved.size.width === 20, 'size(scale)');
    assert(moved.apply(0, 0).x === 1, 'apply');
    assert(moved.resolve().chain.length === 7, 'resolve');
    assert(moved.toString().startsWith('Frame('), 'toString');
    assert(Frame.from({ Width: 2, Height: 3 }).width === 2, 'from');
    assert(FILTER.Nearest === 'nearest', 'FILTER');
    assert(TRANSFORM.Offset === 'offset', 'TRANSFORM');
  },

  Palette() {
    const palette = Palette.from({ Colors: [[1, 2, 3]] });

    assert(palette.size === 1, 'size');
    assert(palette.at(0)?.join() === '1,2,3', 'at');
    assert(Palette.from(undefined).size === 0, 'from(undefined)');
  },

  FrameSelector() {
    const selector = FrameSelector.from({
      __class__: 'CLoopFrameSelector',
      Image: 'x',
      Speed: 2,
      'Start Frame': 0,
    });

    assert(selector?.type === 'CLoopFrameSelector', 'type');
    assert(selector?.image === 'x', 'image');
    assert(selector?.speed === 2, 'speed');
    assert(selector?.startFrame === 0, 'startFrame');
    assert(selector?.isAnimated === true, 'isAnimated');
    assert(selector?.frameAt(1, { frames: 4 }) === 2, 'frameAt');
    assert(selector?.toString().startsWith('CLoopFrameSelector('), 'toString');
    assert(FrameSelector.from(undefined) === undefined, 'from(undefined)');
  },

  Overlay() {
    const overlay = new Overlay({
      __class__: 'CFrameOverlayTextOverlay',
      Name: 'Score',
      Text: '0',
    });

    assert(overlay.kind === 'text', 'kind');
    assert(overlay.name === 'Score', 'name');
    assert(overlay.isVisible === true, 'isVisible');
    assert(overlay.text === '0', 'text');
    assert(overlay.toString().startsWith('Overlay('), 'toString');
    assert(overlayKind('CFrameOverlayTextOverlay') === 'text', 'overlayKind');
  },

  Hud() {
    const hud = Hud.from({
      Overlays: [{ __class__: 'CFrameOverlayTextOverlay', Name: 'Score' }],
    });

    assert(hud.overlays.length === 1, 'overlays');
    assert(hud.overlaysOf('text').length === 1, 'overlaysOf');
    assert(hud.find('Score')?.name === 'Score', 'find');
    assert(hud.isEmpty === false, 'isEmpty');
    assert(hud.toString().startsWith('Hud('), 'toString');
    assert(Hud.from(undefined).isEmpty === true, 'from(undefined)');
  },

  ShipSpecialty() {
    const tooltip = ShipSpecialty.from(
      {
        data: {
          'Text Overlays': {
            'Array Item': [
              {
                __class__: 'CFrameOverlayFrameOverlay',
                Image: 'Interface/MenuSpecialtyOverlay',
                Position: [321, 114],
              },
            ],
          },
        },
      },
      {
        data: {
          'Text Overlays': {
            'Array Item': [
              {
                __class__: 'CFrameOverlaySequenceOverlay',
                ID: 'HoverShip',
                Position: [401, 121],
                Scale: 1.5,
                Rotate: 45,
                Opacity: 0.5,
              },
              {
                __class__: 'CFrameOverlayTextOverlay',
                'Text String': 'Ship Specialty',
                'Text Bounds Width': 218,
                Position: [291, 145],
              },
              {
                __class__: 'CFrameOverlayTextOverlay',
                ID: 'Item01Text',
                Position: [370, 172],
              },
              {
                __class__: 'CFrameOverlaySequenceOverlay',
                ID: 'Player1Item1Icon',
                Position: [346, 177],
                Scale: 2,
                Rotate: 15,
                Opacity: 0.75,
              },
            ],
          },
        },
      },
    );

    assert(tooltip.background?.image === 'Interface/MenuSpecialtyOverlay', 'background');
    assert(tooltip.background?.opacity === 1, 'background opacity');
    assert(tooltip.hover?.x === 401, 'hover');
    assert(tooltip.hoverScale === 1.5, 'hover scale');
    assert(tooltip.hoverRotate === 45, 'hover rotate');
    assert(tooltip.hoverOpacity === 0.5, 'hover opacity');
    assert(tooltip.title?.text === 'Ship Specialty', 'title');
    assert(tooltip.items.length === 1, 'items');
    assert(tooltip.items[0].iconScale === 2, 'icon scale');
    assert(tooltip.items[0].iconRotate === 15, 'icon rotate');
    assert(tooltip.items[0].iconOpacity === 0.75, 'icon opacity');
    assert(tooltip.isEmpty === false, 'isEmpty');
    assert(tooltip.toString().startsWith('ShipSpecialty('), 'toString');
    assert(ShipSpecialty.from(undefined, undefined).isEmpty === true, 'from(undefined)');
  },

  MainMenu() {
    const overlay = MainMenu.from({
      data: {
        'Text Font': 'Fonts/Big White',
        'Text Overlays': {
          'Array Item': [
            {
              __class__: 'CFrameOverlayFrameOverlay',
              Image: 'Interface/MainMenuShipShield',
              Position: [333, 150],
              Opacity: 0.8,
            },
          ],
        },
      },
    });

    assert(overlay.images.length === 1, 'images');
    assert(overlay.images[0].image === 'Interface/MainMenuShipShield', 'image');
    assert(overlay.images[0].position.x === 333, 'position');
    assert(overlay.images[0].opacity === 0.8, 'opacity');
    assert(overlay.font === 'Fonts/Big White', 'font');
    assert(overlay.isEmpty === false, 'isEmpty');
    assert(overlay.toString().startsWith('MainMenu('), 'toString');
    assert(MainMenu.from(undefined).isEmpty === true, 'from(undefined)');
  },

  MyStuff() {
    const layout = MyStuff.from({
      data: {
        'Text Font': 'Fonts/Big White',
        'Text Overlays': {
          'Array Item': [
            { __class__: 'CFrameOverlaySequenceOverlay', ID: 'BALL', Position: [10, 20] },
            { __class__: 'CFrameOverlaySequenceOverlay', ID: 'SHIP', Position: [30, 40] },
            {
              __class__: 'CFrameOverlayPositionMarker',
              ID: 'B_01',
              Position: [1, 2],
              Size: [27, 27],
              Title: 'Ball slot',
              'Tool Tip': 'Pick a ball',
              'Size Automatically': 1,
              Opacity: 0.5,
            },
            {
              __class__: 'CFrameOverlayPositionMarker',
              ID: 'B_00',
              Position: [3, 4],
              Size: [27, 27],
            },
            {
              __class__: 'CFrameOverlayPositionMarker',
              ID: 'S_00',
              Position: [5, 6],
              Size: [52, 53],
            },
          ],
        },
      },
    });

    assert(layout.ball?.x === 10 && layout.ball.y === 20, 'ball');
    assert(layout.ship?.x === 30 && layout.ship.y === 40, 'ship');
    assert(layout.balls[0].id === 'B_00', 'balls are sorted');
    assert(layout.ships[0].id === 'S_00', 'ships');
    assert(layout.slot('B_01')?.position.x === 1, 'slot');
    assert(layout.slot('B_01')?.title === 'Ball slot', 'slot title');
    assert(layout.slot('B_01')?.toolTip === 'Pick a ball', 'slot tooltip');
    assert(layout.slot('B_01')?.sizeAutomatically === true, 'slot size automatically');
    assert(layout.slot('B_01')?.opacity === 0.5, 'slot opacity');
    assert(layout.font === 'Fonts/Big White', 'font');
    assert(layout.isEmpty === false, 'isEmpty');
    assert(layout.toString().startsWith('MyStuff('), 'toString');
    assert(MyStuff.from(undefined).isEmpty === true, 'from(undefined)');
  },

  LevelPack(fixtures) {
    const pack = fixtures.allPacks[0];

    assert(pack instanceof LevelPack, 'the fixture is not a LevelPack');
    assert(typeof pack.name === 'string', 'name');
    assert(typeof pack.author === 'string', 'author');
    assert(typeof pack.description === 'string', 'description');
    assert(Array.isArray(pack.rounds), 'rounds');
    assert(pack.length === pack.rounds.length, 'length');
    assert(pack.at(0)?.name === pack.rounds[0]?.name, 'at');
    assert(
      pack.round(pack.rounds[0].name) === undefined ||
        pack.round(pack.rounds[0].name) instanceof BrickLayout,
      'round',
    );
    assert([...pack].length === pack.length, 'iterator');
    assert(pack.toJSON() === pack.raw, 'toJSON');
  },

  Lottery(fixtures) {
    const lottery = Lottery.fromLayout(fixtures.round);

    assert(typeof lottery.has('__missing__') === 'boolean', 'has');
    assert(Array.isArray(lottery.pool('__missing__')), 'pool');
    assert(lottery.draw('__missing__', new Random('x')) === undefined, 'draw');
    assert(lottery.toString().startsWith('Lottery('), 'toString');
  },

  TutorialHistory() {
    const history = new TutorialHistory();

    assert(history.has('a') === false, 'has');
    assert(history.mark('a') === true, 'mark');
    assert(history.mark('a') === false, 'mark(twice)');
    assert(TutorialHistory.from({ Tutorial: ['a'] }).has('a'), 'from');
  },

  MascotClip(fixtures) {
    const clip = new MascotClip(fixtures.clips[0].raw);

    assert(typeof clip.type === 'string', 'type');
    assert(typeof clip.name === 'string', 'name');
    assert(typeof clip.loops === 'boolean', 'loops');
    void clip.frames;
    assert(Array.isArray(clip.children), 'children');
    assert(clip.toString().startsWith('MascotClip('), 'toString');
  },

  Mascot(fixtures) {
    const mascot = Mascot.from(fixtures.clips.map((clip) => clip.raw));

    assert(mascot.size > 0, 'size');
    const [first] = mascot.clips.keys();
    assert(mascot.get(first) !== undefined, 'get');
    assert(mascot.play(first) !== undefined, 'play');
    assert(Mascot.from(undefined).size === 0, 'from(undefined)');
  },

  Tutorial(fixtures) {
    const [tutorial] = fixtures.tutorials;

    assert(typeof tutorial.title === 'string', 'title');
    assert(typeof tutorial.text === 'string', 'text');
    assert(typeof tutorial.art === 'string', 'art');
    assert(tutorial.toString().startsWith('Tutorial('), 'toString');
    assert(Tutorial.from(undefined).title === '', 'from(undefined)');
  },

  MusicMixerData() {
    const data = new MusicMixerData(['a', 'b']);

    assert(data.tracks.length === 2, 'tracks');
    assert(data.next(new Random('x')) !== undefined, 'next');
    assert(new MusicMixerData().next(new Random('x')) === undefined, 'next(empty)');

    const parsed = MusicMixerData.from({
      __class__: 'CMusicMixerData',
      'Num Seconds To Switch': 3,
      'Full Mix Song': 'full.ogg',
      'Med Mix Song': 'med.ogg',
      'Ambiant Song': 'ambient.ogg',
    });

    assert(parsed.duration === 3, 'duration');
    assert(parsed.tracks.includes('ambient.ogg'), 'Ambiant Song spelling');
  },

  MusicPicker() {
    const silent = MusicPicker.from({ __class__: 'CMusicPickerNoMusic' });
    const choose = MusicPicker.from({
      __class__: 'CMusicPickerChooseMusic',
      'Music To Play': 'x.ogg',
    });
    const fallback = MusicPicker.from({ __class__: 'CMusicPickerDefault' });

    assert(silent.isSilent === true, 'isSilent');
    assert(silent.resolve() === undefined, 'silent.resolve');
    assert(choose.resolve() === 'x.ogg', 'choose.resolve');
    assert(fallback.resolve('y.ogg') === 'y.ogg', 'fallback.resolve');
    assert(choose.toString().startsWith('MusicPicker('), 'toString');
  },

  MusicMixer() {
    const mixer = new MusicMixer({ duration: 2 });

    assert(mixer.isCrossfading === false, 'isCrossfading');
    mixer.play('a.ogg');
    mixer.update(2);
    mixer.play('b.ogg');
    assert(mixer.isCrossfading === true, 'isCrossfading(true)');
    mixer.update(1);
    assert(mixer.outgoingVolume === 0.5, 'outgoingVolume');
    assert(mixer.incomingVolume === 0.5, 'incomingVolume');
    mixer.update(1);
    assert(mixer.current === 'b.ogg', 'update');
  },

  ParticleGenerator(fixtures) {
    const [generator] = fixtures.particles;

    assert(typeof generator.count === 'number', 'count');
    assert(typeof generator.velocity === 'number', 'velocity');
    assert(typeof generator.coneAngle === 'number', 'coneAngle');
    assert(typeof generator.fade === 'number', 'fade');
    assert(Array.isArray(generator.types), 'types');
    assert(typeof generator.isEmpty === 'boolean', 'isEmpty');
    assert(Array.isArray(generator.spawn(new Random('x'))), 'spawn');
    assert(generator.toString().startsWith('ParticleGenerator('), 'toString');
  },

  ParticleDefinition() {
    const definition = ParticleDefinition.from({
      __class__: 'CParticleDefinition',
      'Time To Live': 2,
      Sequence: 'Effects/Spark',
      Gravity: 300,
      Colors: { Color: [[255, 255, 255]] },
    });

    assert(definition.timeToLive === 2, 'timeToLive');
    assert(definition.sequence === 'Effects/Spark', 'sequence');
    assert(definition.colors.length === 1, 'colors');
    assert(definition.toString().startsWith('ParticleDefinition('), 'toString');
    assert(ParticleDefinition.from(undefined).sequence === '', 'from(undefined)');
  },

  ParticleSystem(fixtures) {
    const system = new ParticleSystem();
    const [generator] = fixtures.particles;

    assert(system.add(generator) === system, 'add');
    assert(system.get(generator.name) === generator, 'get');
    assert(system.size === 1, 'size');
    assert(Array.isArray(system.spawn(generator.name, new Random('x'))), 'spawn');
    assert(system.spawn('__missing__', new Random('x')).length === 0, 'spawn(missing)');

    const document = ParticleSystem.from({
      __class__: 'CParticleSystem',
      'Generate Counts': { 'Generate Count': 10 },
      'How Long To Generate': 4,
      Speed: 16,
      'Emitter Polygon': [0, 0, 1, 1],
      'Particle Definitions': {
        'Particle Definition': {
          __class__: 'CParticleDefinition',
          'Time To Live': 2,
          Sequence: 'Effects/Spark',
          Gravity: 300,
          Colors: { Color: [[255, 255, 255]] },
        },
      },
    });

    assert(document.generateCounts[0] === 10, 'generateCounts');
    assert(document.howLongToGenerate === 4, 'howLongToGenerate');
    assert(document.emitterPolygon.length === 4, 'emitterPolygon');
    assert(document.definitions.length === 1, 'definitions');
    assert(document.definitions[0].timeToLive === 2, 'definition');
  },

  PowerUp(fixtures) {
    const powerUp = new PowerUp(fixtures.powerUps[0].raw, 'x');

    assert(typeof powerUp.name === 'string', 'name');
    assert(typeof powerUp.type === 'string', 'type');
    assert(typeof powerUp.specialtyName === 'string', 'specialtyName');
    assert(typeof powerUp.description === 'string', 'description');
    assert(typeof powerUp.weight === 'number', 'weight');
    assert(typeof powerUp.breaks === 'boolean', 'breaks');
    assert(typeof powerUp.score === 'number', 'score');
    assert(typeof powerUp.kind === 'string', 'kind');
    void powerUp.plugin;
    void powerUp.accessory;
    void powerUp.shot;
    void powerUp.spawns;
    assert(typeof powerUp.sequence === 'string', 'sequence');
    assert(typeof powerUp.karma === 'string', 'karma');
    assert(typeof powerUp.tutorial === 'string', 'tutorial');
    assert(typeof powerUp.activationSound === 'string', 'activationSound');
    assert(powerUp.toString().startsWith('PowerUp('), 'toString');

    const probe = fixtures.powerUpCatalogue.get('Probe');

    assert(probe?.plugin?.__class__ === 'CBallPlugInProbe', 'Probe plugin');
    assert(probe?.shot?.__class__ === 'CShotProbe', 'Probe shot');
    assert(probe?.kind === 'ball', 'Probe kind');
  },

  PowerUpCatalogue(fixtures) {
    const catalogue = fixtures.powerUpCatalogue;

    assert(catalogue.size > 0, 'size');
    assert(Array.isArray(catalogue.all), 'all');
    assert(catalogue.get('__missing__') === undefined, 'get');
    assert(catalogue.get('Bomb Ball')?.name === 'EMP Bomb', 'get by file key');
    assert(Array.isArray(catalogue.candidates()), 'candidates');
    assert(catalogue.draw(new Random('x')) !== undefined, 'draw');
    assert(catalogue.add(new PowerUp({ Name: 'X' }, 'X')) === catalogue, 'add');
  },

  Levelset(fixtures) {
    const levelset = Levelset.from(fixtures.levelset.raw);

    assert(levelset.fileName.length > 0, 'fileName');
    assert(typeof levelset.author === 'string', 'author');
    assert(typeof levelset.description === 'string', 'description');
    assert(typeof levelset.totalRounds === 'number', 'totalRounds');
    assert(levelset.toString().startsWith('Levelset('), 'toString');
    assert(Levelset.from(undefined).fileName === '', 'from(undefined)');
  },

  LevelsetCatalogue(fixtures) {
    const catalogue = fixtures.levelsets;

    assert(catalogue.size > 0, 'size');
    assert(Array.isArray(catalogue.all), 'all');
    assert(Array.isArray(catalogue.names), 'names');
    assert(catalogue.get('__missing__') === undefined, 'get');
    assert(catalogue.get(catalogue.names[0]) !== undefined, 'get(first)');
    assert(catalogue.has(catalogue.names[0]) === true, 'has');
    assert([...catalogue].length === catalogue.size, 'iterator');
    assert(Array.isArray(catalogue.toJSON()), 'toJSON');
    assert(catalogue.toString().startsWith('Levelsets('), 'toString');
    assert(LevelsetCatalogue.from(undefined).size === 0, 'from(undefined)');
  },

  GameType(fixtures) {
    const [gameType] = fixtures.gameTypes;

    assert(typeof gameType.name === 'string', 'name');
    assert(typeof gameType.description === 'string', 'description');
    assert(typeof gameType.isTutorial === 'boolean', 'isTutorial');
    assert(GameType.from(undefined).name === '', 'from(undefined)');
  },

  SuspendedGame(fixtures) {
    const game = SuspendedGame.from(fixtures.stats);

    assert(typeof game.roundSet === 'string', 'roundSet');
    assert(typeof game.round === 'number', 'round');
    assert(typeof game.exists === 'boolean', 'exists');
    assert(SuspendedGame.from(undefined).exists === false, 'from(undefined)');
  },

  Progression(fixtures) {
    const progress = new Progression(fixtures.ranks, 10);

    assert(Array.isArray(progress.ranks), 'ranks');
    assert(typeof progress.experience === 'number', 'experience');
    assert(progress.rankFor(0) !== undefined, 'rankFor');
    assert(progress.nextRank(0) !== undefined || progress.ranks.length <= 1, 'nextRank');
    assert(Array.isArray(progress.unlocked(1e9).ships), 'unlocked');
    assert(typeof progress.progress === 'number', 'progress');
    assert(Progression.readExperience(fixtures.stats) >= 0, 'readExperience');
    assert(Progression.readUnlock('!None') === undefined, 'readUnlock');
  },

  RoundStats() {
    const stats = new RoundStats();

    stats.bricksDestroyed = 1;
    stats.ringsFound = 1;
    stats.totalRings = 2;
    stats.ballsRemaining = 1;
    assert(stats.isCleared === true, 'isCleared');
    assert(stats.ringPercent === 0.5, 'ringPercent');
    assert(stats.toJSON().BricksDestroyed === '1', 'toJSON');
  },

  Projectile(fixtures) {
    const powerUp = fixtures.powerUps.find((candidate) => candidate.shot !== undefined);
    const shot = Projectile.from(powerUp?.shot ?? { __class__: 'CShotBasic', 'Shot Speed': 1 });

    assert(typeof shot?.type === 'string', 'type');
    assert(typeof shot?.sequence === 'string', 'sequence');
    assert(typeof shot?.speed === 'number', 'speed');
    assert(typeof shot?.hitsBall === 'boolean', 'hitsBall');
    assert(shot?.toString().startsWith('Projectile('), 'toString');
    assert(
      projectileAngle({ __class__: 'CProjectileAngleAbsoluteAngle', Angle: 90 }) === 90,
      'angle',
    );
    assert(Projectile.from(undefined) === undefined, 'from(undefined)');
  },

  Planet(fixtures) {
    const planet = fixtures.quests.flatMap((quest) => quest.planets)[0] ?? new Planet();

    assert(typeof planet.name === 'string', 'name');
    assert(typeof planet.description === 'string', 'description');
    assert(typeof planet.roundSet === 'string', 'roundSet');
    assert(typeof planet.unlockAfter === 'number', 'unlockAfter');
    assert(Array.isArray(planet.environments), 'environments');
    assert(typeof planet.difficulty === 'number', 'difficulty');
    assert(typeof planet.image('small') === 'string', 'image');
    assert(planet.toString().startsWith('Planet('), 'toString');
  },

  Quest(fixtures) {
    const [quest] = fixtures.quests;

    assert(typeof quest.name === 'string', 'name');
    assert(typeof quest.description === 'string', 'description');
    assert(typeof quest.image === 'string', 'image');
    assert(typeof quest.sortRank === 'number', 'sortRank');
    assert(typeof quest.questId === 'number', 'questId');
    assert(typeof quest.playableLockedPlanets === 'number', 'playableLockedPlanets');
    assert(Array.isArray(quest.planets), 'planets');
    assert(quest.length === quest.planets.length, 'length');
    assert(quest.planetFor('__missing__') === undefined, 'planetFor');
    assert(quest.toString().startsWith('Quest('), 'toString');
    assert(Quest.from(undefined).length === 0, 'from(undefined)');
  },

  Random() {
    const random = new Random('x');

    assert(typeof random.state === 'number', 'state');
    assert(typeof Random.hash('x') === 'number', 'hash');
    assert(random.reseed('y') === random, 'reseed');
    assert(typeof random.next() === 'number', 'next');
    assert(typeof random.integer(0, 1) === 'number', 'integer');
    assert(typeof random.float() === 'number', 'float');
    assert(random.pick([1]) === 1, 'pick');
    assert(random.shuffle([1, 2]).length === 2, 'shuffle');
    assert(random.weighted([1], () => 1) === 1, 'weighted');
    assert(typeof random.toFunction() === 'function', 'toFunction');
  },

  Scenery() {
    const scenery = Scenery.from({
      __class__: 'CDecorationSet',
      Size: [10, 10],
      Decorations: { Decoration: [{ __class__: 'CDecal' }] },
    });

    assert(Array.isArray(scenery.decorations), 'decorations');
    assert(Array.isArray(scenery.shapes), 'shapes');
    assert(Array.isArray(scenery.decals), 'decals');
    assert(scenery.size instanceof Vector, 'size');
    assert(typeof scenery.isEmpty === 'boolean', 'isEmpty');
    assert(Scenery.frameOf({}) === undefined, 'frameOf');
    assert(scenery.toString().startsWith('Scenery('), 'toString');
  },

  Ship(fixtures) {
    const [ship] = fixtures.ships;

    assert(typeof ship.sequence === 'string', 'sequence');
    assert(typeof ship.hasLargerEngines === 'boolean', 'hasLargerEngines');
    assert(Array.isArray(ship.specialties), 'specialties');
    assert(
      Array.isArray(ship.resolveSpecialties(fixtures.powerUpCatalogue).powerUps),
      'resolveSpecialties',
    );
    assert(Array.isArray(ship.specialtyPowerUps(fixtures.powerUpCatalogue)), 'specialtyPowerUps');
    assert(typeof ship.description === 'string', 'description');
    assert(ship.mount(undefined) === undefined, 'mount(undefined)');
    assert(ship.dismount() === undefined, 'dismount');
    assert(ship.weapon === undefined, 'weapon');
    assert(ship.toString().startsWith('Ship('), 'toString');
  },

  ShipAccessory(fixtures) {
    const powerUp = fixtures.powerUps.find((candidate) => candidate.accessory !== undefined);
    const accessory = ShipAccessory.from(powerUp?.accessory ?? { __class__: 'CAccessoryGunLaser' });

    assert(typeof accessory?.type === 'string', 'type');
    assert(typeof accessory?.cooldown === 'number', 'cooldown');
    assert(typeof accessory?.max === 'number', 'max');
    assert(typeof accessory?.sound === 'string', 'sound');
    assert(typeof accessory?.leftGunSequence === 'string', 'leftGunSequence');
    assert(typeof accessory?.rightGunSequence === 'string', 'rightGunSequence');
    assert(typeof accessory?.topGunSequence === 'string', 'topGunSequence');
    assert(typeof accessory?.recoilRecoverSpeed === 'number', 'recoilRecoverSpeed');
    assert(typeof accessory?.recoilDistance === 'number', 'recoilDistance');
    assert(typeof accessory?.shotOrigin.x === 'number', 'shotOrigin');
    void accessory?.shot;
    assert(accessory?.toString().startsWith('ShipAccessory('), 'toString');
    assert(ShipAccessory.from(undefined) === undefined, 'from(undefined)');
  },

  ShipControl(fixtures) {
    const [control] = fixtures.shipControls;

    assert(control !== undefined, 'ship control');
    assert(control.type.length > 0, 'type');
    assert(Array.isArray(control.controls), 'controls');
    assert(control.controls.length > 0, 'controls(empty)');
    assert(control.toString().startsWith('ShipControl('), 'toString');
    assert(ShipControl.from(undefined).controls.length === 0, 'from(undefined)');
  },

  Vector() {
    const vector = new Vector(1, 2);

    assert(vector.x === 1 && vector.y === 2, 'x/y');
    assert(Vector.from([1, 2]).toString() === '(1, 2)', 'from');
    assert(Vector.distance(new Vector(0, 0), new Vector(3, 4)) === 5, 'distance');
    assert(vector.to(new Vector(3, 4)).toString() === '(3, 4)', 'to');
    assert(vector.distanceTo(new Vector(4, 6)) === 5, 'distanceTo');
    assert(vector.add(new Vector(1, 1)).toString() === '(2, 3)', 'add');
    assert(vector.clone() !== vector, 'clone');
    assert(vector.toJSON().join() === '1,2', 'toJSON');
    assert(vector.toString() === '(1, 2)', 'toString');
    assert(BOARD.width === 800 && BOARD.height === 600, 'BOARD');
    assert(BOARD_SIZE.toString() === '(800, 600)', 'BOARD_SIZE');
  },
};

/**
 * The expression helpers are not a class, but they are part of the public
 * surface of `Expression.js`; this keeps them covered without a fake class.
 *
 * @returns {void}
 */
export function validateExpressionHelpers() {
  const context = { level: { score: 0 } };

  assert(isExpression({}), 'isExpression');
  assert(evaluate(1, context) === 1, 'evaluate');
  assert(evaluateNumber('2', context) === 2, 'evaluateNumber');
  assert(evaluateBoolean(1, context) === true, 'evaluateBoolean');
  assert(resolveTarget({ Name: 'x' }, context) === undefined, 'resolveTarget');
  assert(targetPosition({ Name: 'x' }, context) instanceof Vector, 'targetPosition');
  assert(formatDuration(65) === '1:05', 'formatDuration');

  assert(evaluate({ __class__: 'CExpressionNumber', Value: 42 }, context) === 42, 'number');
  assert(
    evaluate({ __class__: 'CExpressionAsRomanNumerals', 'Value to Convert': 1994 }, context) ===
      'MCMXCIV',
    'roman numerals',
  );
  assert(
    evaluate(
      {
        __class__: 'CExpressionDistanceBetweenPoints',
        'Point 1': { __class__: 'CScriptPositionAbsolutePoint', Position: [0, 0] },
        'Point 2': { __class__: 'CScriptPositionAbsolutePoint', Position: [3, 4] },
      },
      {
        level: {
          positionOf: (node) => new Vector(node.Position[0], node.Position[1]),
        },
      },
    ) === 5,
    'distance between points',
  );
  assert(
    evaluate({ __class__: 'CExpressionAsciiValue', Text: 'A' }, context) === 65,
    'ascii value',
  );
  assert(
    evaluate({ __class__: 'CExpressionCountTextCharacters', Operand: 'hello' }, context) === 5,
    'count text characters',
  );
  assert(
    evaluate(
      {
        __class__: 'CExpressionPartOfText',
        Text: 'abcdef',
        'Number Of Characters To Skip': 2,
        'Number Of Characters To Include': 3,
      },
      context,
    ) === 'cde',
    'part of text',
  );
  assert(
    evaluate(
      { __class__: 'CExpressionAppendText', 'Operand A': 'a', 'Operand B': 'b' },
      context,
    ) === 'ab',
    'append text',
  );
  assert(
    evaluate({ __class__: 'CExpressionPlayerIsRecalling' }, context) === 0,
    'player is recalling',
  );
  assert(
    evaluate(
      { __class__: 'CExpressionTimmedBallBouncedOffShip' },
      { level: { shipBounces: 3 } },
    ) === 3,
    'timmed ball bounces',
  );

  const deterministic = { level: { random: { next: () => 0.5 } } };
  assert(
    evaluate(
      {
        __class__: 'CExpressionRandomFloat',
        'Minumum (inclusive)': 0,
        'Maximum (inclusive)': 10,
      },
      deterministic,
    ) === 5,
    'random float uses the level generator',
  );
  assert(
    evaluate(
      {
        __class__: 'CExpressionRandomInteger',
        'Minumum (inclusive)': 1,
        'Maximum (inclusive)': 10,
      },
      deterministic,
    ) === 6,
    'random integer uses the level generator',
  );

  const near = {
    level: {
      positionOf: () => new Vector(),
      bricksInBox: () => [
        { type: 'CBrickNormal' },
        { type: 'CBrickPositionMarker' },
        { type: 'CBrickPoisonousSpaceship' },
      ],
    },
  };
  assert(
    evaluate(
      {
        __class__: 'CExpressionBricksNearPosition',
        Position: {},
        Range: [1, 1],
        'Ignore Position Markers': 1,
        'Count Poisonous Spaceships': 1,
      },
      near,
    ) === 2,
    'bricks near position flags',
  );
  assert(
    evaluate(
      {
        __class__: 'CExpressionBricksNearPosition',
        Position: {},
        Range: [1, 1],
        'Ignore Position Markers': 1,
      },
      near,
    ) === 1,
    'bricks near position excludes spaceships by default',
  );
}

/**
 * The strategy helpers, for the same reason as {@link validateExpressionHelpers}.
 *
 * @returns {void}
 */
export function validateStrategyHelpers() {
  assert(orbitAngle({ __class__: 'CSecondsPerRotationOrbitSpeed', Speed: 2 }, 1) === 180, 'orbit');
  assert(
    legDuration({ __class__: 'CSecondsPerLegMoveBetweenPointsSpeed', Speed: 3 }, 100) === 3,
    'leg',
  );
  assert(scaleOf({ __class__: 'CScaleTypeProportionate', by: 2 }) === 2, 'scale');
  assert(
    Math.round(
      faceAngle(
        { __class__: 'CFaceAngleTowardsPosition', Position: [100, 0] },
        {
          origin: { x: 0, y: 0 },
        },
      ),
    ) === 90,
    'face',
  );
}
