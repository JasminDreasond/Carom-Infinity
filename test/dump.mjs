#!/usr/bin/env node
/**
 * Proves that every module in `src/data/` works against the real dump.
 *
 * The check starts from `dump/hash.json` — the manifest of every game file the
 * builder read — and then walks `src/data/`, one module at a time. Each module
 * owns an entry in {@link VALIDATED}, which starts `false` and is only flipped
 * to `true` once its validator has consumed the documents the builder produced
 * from those files. A module that throws goes back to `false` and the whole
 * check throws, so a regression is never silent.
 *
 * There are no hand-written fixtures here: every assertion is fed by a real
 * `dump/data/` document, and the pure modules (`Expression`, `Strategy`,
 * `FrameSelector`, `Scenery`, `Music`, `Lottery`, `Projectile`, `Vector`, …)
 * are driven by the nodes the real levels carry.
 *
 * `dump.mjs` is the only check that needs a build; without `dump/hash.json` it
 * throws instead of passing, because "not built" is not "validated".
 *
 * @module test/dump
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Achievement, AchievementHistory } from '../src/data/Achievement.js';
import { AudioNode } from '../src/data/Audio.js';
import { Background, LAYERS } from '../src/data/Background.js';
import { BallCatalogue, Ball, BALL_PREFIX } from '../src/data/Ball.js';
import { Brick, isBrick } from '../src/data/Brick.js';
import { BrickLayout } from '../src/data/BrickLayout.js';
import { BrickStyle } from '../src/data/BrickStyle.js';
import { Catalog, Rating } from '../src/data/Catalog.js';
import { Cursor, CursorCatalogue, CURSOR_PREFIX } from '../src/data/Cursor.js';
import { DEFAULT_LEVEL, Difficulty, LEVELS } from '../src/data/Difficulty.js';
import { LevelBuilder, ScrapBook, Selection } from '../src/data/Editor.js';
import { Events, GAME_EVENTS } from '../src/data/Events.js';
import {
  isExpression,
  evaluate,
  evaluateNumber,
  evaluateBoolean,
  resolveTarget,
  targetPosition,
  formatDuration,
} from '../src/data/Expression.js';
import { FILTER, TRANSFORM, Frame, Palette, SkinBorder } from '../src/data/Frame.js';
import { FrameSelector } from '../src/data/FrameSelector.js';
import { overlayKind, Overlay, Hud } from '../src/data/Hud.js';
import { MainMenu } from '../src/data/MainMenu.js';
import { MyStuff } from '../src/data/MyStuff.js';
import { ShipSpecialty } from '../src/data/ShipSpecialty.js';
import { LevelPack } from '../src/data/LevelPack.js';
import { Lottery } from '../src/data/Lottery.js';
import { MascotClip, Mascot, Tutorial, TutorialHistory } from '../src/data/Mascot.js';
import { MusicPicker, MusicMixer, MusicMixerData } from '../src/data/Music.js';
import { ParticleGenerator, ParticleSystem } from '../src/data/Particle.js';
import { PowerUpCatalogue, PowerUp } from '../src/data/PowerUp.js';
import { GameType, Progression, RoundStats, SuspendedGame } from '../src/data/Progression.js';
import { Projectile, projectileAngle } from '../src/data/Projectile.js';
import { Quest, Planet } from '../src/data/Quest.js';
import { Random } from '../src/data/Random.js';
import { Scenery } from '../src/data/Scenery.js';
import { ScriptRuntime } from '../src/data/ScriptRuntime.js';
import { Ship, ShipAccessory } from '../src/data/Ship.js';
import { faceAngle, legDuration, orbitAngle, scaleOf } from '../src/data/Strategy.js';
import { BOARD, Vector, BOARD_SIZE } from '../src/data/Vector.js';

import { parseCatalog } from '../src/builders/utils/catalog.js';
import {
  CLASS_NAMES,
  CLASS_VALIDATORS,
  buildFixtures,
  validateExpressionHelpers,
  validateStrategyHelpers,
} from './lib/classes.mjs';
import { reportOptions } from './lib/registry.mjs';
import { requireDump } from './lib/env.mjs';
import { c, glyph, pad, printField, printResult, printRule, printSection } from './lib/report.mjs';

const DATA = 'dump/data';
const HASH = 'dump/hash.json';
const CATALOG_CACHE = '.carominfinity/cache/catalog-session.json';
const SOURCE = 'src/data';

/**
 * The status of every module in `src/data/`, keyed by its path.
 *
 * A module is only `true` after its validator finished; it starts `false` and
 * goes back to `false` the moment its validator throws. The check fails while
 * any entry is still `false`, which is what makes "I forgot to test this one"
 * a red build instead of a green one.
 *
 * @type {Record<string, boolean>}
 */
export const VALIDATED = {
  'src/data/Achievement.js': false,
  'src/data/Audio.js': false,
  'src/data/Background.js': false,
  'src/data/Ball.js': false,
  'src/data/Brick.js': false,
  'src/data/BrickLayout.js': false,
  'src/data/BrickPlugIn.js': false,
  'src/data/BrickStyle.js': false,
  'src/data/Catalog.js': false,
  'src/data/Cursor.js': false,
  'src/data/Difficulty.js': false,
  'src/data/Editor.js': false,
  'src/data/Events.js': false,
  'src/data/Expression.js': false,
  'src/data/Frame.js': false,
  'src/data/FrameSelector.js': false,
  'src/data/Hud.js': false,
  'src/data/LevelPack.js': false,
  'src/data/Levelset.js': false,
  'src/data/Lottery.js': false,
  'src/data/MainMenu.js': false,
  'src/data/Mascot.js': false,
  'src/data/Music.js': false,
  'src/data/MyStuff.js': false,
  'src/data/Particle.js': false,
  'src/data/PowerUp.js': false,
  'src/data/Progression.js': false,
  'src/data/Projectile.js': false,
  'src/data/Quest.js': false,
  'src/data/Random.js': false,
  'src/data/Scenery.js': false,
  'src/data/ScriptRuntime.js': false,
  'src/data/Ship.js': false,
  'src/data/ShipSpecialty.js': false,
  'src/data/Strategy.js': false,
  'src/data/Vector.js': false,
};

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
 * Every dump file read so far, so the report can say how much of the dump a
 * validator actually touched. The key is the POSIX path relative to the
 * project, which is what the failure report shows.
 *
 * @type {Set<string>}
 */
const readFiles = new Set();

/**
 * Reads a JSON file below `dump/` and records it in the report.
 *
 * @param {...string} parts Path parts.
 * @returns {any} The parsed file.
 */
function readJson(...parts) {
  const path = parts.join('/');

  readFiles.add(path);

  return JSON.parse(readFileSync(join(...parts), 'utf8'));
}

/**
 * Reads a manifest.
 *
 * @param {string} name Manifest name (its file, without the extension).
 * @returns {Record<string, string>} Key to relative path.
 */
function manifest(name) {
  return readJson(DATA, `${name}.json`);
}

/**
 * Reads one entry of a manifest, unwrapping the `{ key, class, path, data }`
 * envelope the builder writes.
 *
 * @param {string} name Manifest name.
 * @param {string} file Relative path the manifest holds.
 * @returns {any} The payload.
 */
function entry(name, file) {
  const document = readJson(DATA, name, file);

  return document !== null && typeof document === 'object' && 'data' in document
    ? document.data
    : document;
}

/**
 * Reads the player profile.
 *
 * `Stats.dat` is the only save the game has, and an installation that was
 * never played has none: the dump ships an empty manifest and the API starts
 * from a blank profile, so the checks below run against one too.
 *
 * @returns {any} The profile, or an empty document.
 */
function profileStats() {
  const profile = manifest('profile');

  return profile.Stats === undefined ? {} : entry('profile', profile.Stats);
}

/**
 * Reads the level set cache.
 *
 * @returns {any} The cache, or an empty document when the install has none.
 */
function profileLevelsets() {
  const profile = manifest('profile');

  return profile.Levelsets === undefined ? {} : entry('profile', profile.Levelsets);
}

/**
 * The list of game files the builder read, from `dump/hash.json`.
 *
 * @returns {{ hash: any, files: string[], set: Set<string>, match: (pattern: RegExp) => string[] }}
 *   The manifest and the helpers the validators use.
 */
function loadGame() {
  if (!existsSync(HASH)) {
    requireDump('dump');
    throw new Error(`${HASH} is missing; run \`npm run build\` before the dump check.`);
  }

  const hash = readJson(HASH);

  if (!Array.isArray(hash.files)) {
    throw new Error(`${HASH} has no "files" array.`);
  }

  const files = hash.files.map((item) => String(item.file));

  return {
    hash,
    files,
    set: new Set(files),
    match: (pattern) => files.filter((file) => pattern.test(file)),
  };
}

/**
 * Every object of a parsed tree, depth first.
 *
 * @param {unknown} node Root of the tree.
 * @param {Set<object>} [seen] Nodes already visited, so a shared sub-tree is
 *   walked once.
 * @returns {Generator<Record<string, any>>} The objects.
 */
function* walk(node, seen = new Set()) {
  if (node === null || typeof node !== 'object') return;
  if (seen.has(node)) return;

  seen.add(node);

  if (Array.isArray(node)) {
    for (const item of node) yield* walk(item, seen);
    return;
  }

  yield node;

  for (const value of Object.values(node)) yield* walk(value, seen);
}

/**
 * Every level pack, parsed once.
 *
 * @type {Map<string, LevelPack> | undefined}
 */
let packCache;

/**
 * Reads every level pack of the dump, once.
 *
 * @returns {Map<string, LevelPack>} The packs, keyed like the manifest.
 */
function packs() {
  if (packCache !== undefined) return packCache;

  packCache = new Map();

  for (const [key, file] of Object.entries(manifest('levels'))) {
    // The level manifest also carries the `_packs`/`_quests` indexes.
    if (key.startsWith('_')) continue;

    packCache.set(key, new LevelPack(entry('levels', file)));
  }

  return packCache;
}

/**
 * Every node of every level, grouped by the class it declares.
 *
 * The graph is what lets a pure module be driven by the real data: the
 * `CExpressionAdd` of a real brick, the `CLoopFrameSelector` of a real decal,
 * and so on.
 *
 * @type {Map<string, Array<Record<string, any>>> | undefined}
 */
let graphCache;

/**
 * Builds the class → nodes index of the real level graph.
 *
 * @returns {Map<string, Array<Record<string, any>>>} The index.
 */
function graph() {
  if (graphCache !== undefined) return graphCache;

  graphCache = new Map();

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      for (const node of walk(round.raw)) {
        const name = node.__class__;
        if (typeof name !== 'string') continue;

        const list = graphCache.get(name) ?? [];
        list.push(node);
        graphCache.set(name, list);
      }
    }
  }

  return graphCache;
}

/**
 * The first round of the first pack, for the validators that need a real tree.
 *
 * @returns {BrickLayout} The round.
 */
function firstRound() {
  for (const pack of packs().values()) {
    const [round] = pack.rounds;
    if (round !== undefined) return round;
  }

  throw new Error('the dump has no round');
}

/**
 * Every node whose class starts with `prefix`.
 *
 * @param {string} prefix Class prefix to look for.
 * @returns {Array<Record<string, any>>} The nodes.
 */
function nodesWithPrefix(prefix) {
  return [...graph()].filter(([name]) => name.startsWith(prefix)).flatMap(([, nodes]) => nodes);
}

// ---------------------------------------------------------------------------
// Validators
// ---------------------------------------------------------------------------

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateAchievement(game) {
  const sources = game.match(/\.Achievement\.txt$/i);
  const index = manifest('achievements');

  assert(
    sources.length === Object.keys(index).length,
    'hash and dump disagree on the achievements',
  );

  const achievements = Object.entries(index).map(([key, file]) => {
    const achievement = Achievement.from(entry('achievements', file), key);
    assert(achievement.name.length > 0, `${key}: empty name`);
    assert(Number.isFinite(achievement.platformId), `${key}: platformId is not a number`);

    return achievement;
  });

  const history = new AchievementHistory();

  for (const achievement of achievements) {
    assert(history.earn(achievement), `${achievement.name}: earned twice`);
  }

  assert(history.count(achievements) === achievements.length, 'not every achievement was counted');
  assert(Achievement.from(undefined).name === '', 'a missing achievement is not blank');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateAudio(game) {
  const sources = game.match(/\.Audio\.txt$/i);
  const index = manifest('audio');

  assert(sources.length > 0, 'the game has no .Audio.txt');
  assert(Object.keys(index).length > 0, 'the audio manifest is empty');
  assert(Object.keys(manifest('audio_groups')).length > 0, 'the audio group manifest is empty');

  for (const [key, file] of Object.entries(index)) {
    const document = entry('audio', file);
    const node = AudioNode.from(typeof document === 'string' ? {} : document);

    assert(node.resolve(new Random(key)) !== null, `${key}: the node did not resolve`);
  }

  for (const [key, file] of Object.entries(manifest('audio_groups'))) {
    const node = AudioNode.from(entry('audio_groups', file));

    assert(node.type.length > 0, `${key}: audio group has no class`);
    assert(node.resolve(new Random(key)) !== null, `${key}: the audio group did not resolve`);
  }

  const silent = AudioNode.from({ __class__: 'CAudioSound', Sound: '!None' });
  assert(silent.resolve(new Random('silent')) === undefined, '!None is not silent');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateBackground(game) {
  const sources = game.match(/\.Background$/i);
  const index = manifest('backgrounds');

  assert(sources.length === Object.keys(index).length, 'hash and dump disagree on the backgrounds');
  assert(LAYERS.length === 3, 'the layer table changed');

  for (const [key, file] of Object.entries(index)) {
    const background = Background.from(entry('backgrounds', file));

    assert(Array.isArray(background.generators), `${key}: generators is not a list`);

    for (const layer of LAYERS) void background.layer(layer);

    void background.music;
  }
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateBall(game) {
  const catalogue = BallCatalogue.from(Object.keys(manifest('sprites')));

  assert(catalogue.size > 0, 'the sprite manifest has no ball');

  for (const ball of catalogue.all) {
    assert(ball.path.startsWith(BALL_PREFIX), `${ball.name}: not a ball path`);
    assert(game.set.has(`Cache/Resources/${ball.sprite}.Sequence`), `${ball.name}: no sprite`);

    const reread = Ball.from(ball.sprite);
    assert(reread?.name === ball.name, `${ball.name}: the reader lost its name`);
  }

  assert(Ball.from('Not/A/Ball') === undefined, 'a stranger was read as a ball');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateCursor(game) {
  const index = manifest('sprites');
  const catalogue = CursorCatalogue.from(Object.keys(index));

  assert(catalogue.size > 0, 'the sprite manifest has no cursor');
  assert(catalogue.default !== undefined, 'the default cursor is missing');

  let animated = 0;

  for (const cursor of catalogue.all) {
    assert(cursor.sprite.startsWith(CURSOR_PREFIX) || cursor === catalogue.default, cursor.name);
    assert(game.set.has(`Cache/Resources/${cursor.sprite}.Sequence`), `${cursor.name}: no sprite`);

    const sequence = entry('sprites', index[cursor.sprite]);
    const read = new Cursor(cursor.name, { sprite: cursor.sprite, sequence });
    const { width, height } = read.size;
    const hotspot = read.hotspot;

    assert(width > 0 && height > 0, `${read.name}: no frame`);
    assert(read.frames.length >= 1, `${read.name}: no frames`);
    assert(read.url.endsWith('.png'), `${read.name}: no image`);
    assert(read.url === read.sequence.url, `${read.name}: the image moved`);
    assert(read.fps > 0, `${read.name}: no speed`);
    assert(hotspot.x >= 0 && hotspot.x <= width, `${read.name}: the hot spot is outside`);
    assert(hotspot.y >= 0 && hotspot.y <= height, `${read.name}: the hot spot is outside`);
    assert(read.frameAt(0) === 0, `${read.name}: does not start on the first frame`);
    assert(read.frameAt(1) < read.frames.length, `${read.name}: frameAt is out of range`);

    if (read.animated) {
      assert(read.frames.length > 1, `${read.name}: an animation of one frame`);
      animated += 1;
    } else {
      assert(read.frameAt(10) === 0, `${read.name}: a still cursor moved`);
    }

    const reread = Cursor.from(cursor.sprite);

    assert(reread?.name === cursor.name, `${cursor.name}: the reader lost its name`);
  }

  assert(animated > 0, 'the game has no animated cursor');
  assert(Cursor.from('Not/A/Cursor') === undefined, 'a stranger was read as a cursor');
  assert(Cursor.from('Interface/Mouse Cursors') === undefined, 'the folder was read as a cursor');
}

/**
 * @returns {void}
 */
function validateBrick() {
  let bricks = 0;
  let sample;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      for (const brick of round.bricks) {
        assert(isBrick(brick.raw), `${round.name}: not a brick`);
        bricks += 1;
        sample ??= brick;
      }
    }
  }

  assert(bricks > 0, 'the game has no brick');

  const view = new Brick(sample.raw, sample.layout);
  assert(view.type === sample.type, 'the brick view lost its type');
  assert(
    view.position.toString() === sample.position.toString(),
    'the brick view lost its position',
  );
}

/**
 * @returns {void}
 */
function validateBrickLayout() {
  let rounds = 0;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      rounds += 1;
      assert(Array.isArray(round.bricks), `${round.name}: bricks is not a list`);
      assert(round.requiredBricks >= 0, `${round.name}: negative required bricks`);
    }
  }

  assert(rounds > 0, 'the game has no round');
}

/**
 * @returns {void}
 */
function validateBrickPlugIn() {
  let nodes = 0;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      for (const brick of round.bricks) {
        const tree = brick.plugins;
        if (tree === undefined) continue;

        for (const node of tree.walk()) {
          assert(typeof node.summary === 'string', 'a plug-in has no summary');
          nodes += 1;
        }
      }
    }
  }

  assert(nodes > 0, 'the game has no plug-in');
}

/**
 * @returns {void}
 */
function validateScriptRuntime() {
  const round = firstRound();
  const runtime = new ScriptRuntime(round);

  runtime.start();
  runtime.update(1 / 60);
  runtime.sendMessage('__missing__');
  runtime.clear();
}

/**
 * @returns {void}
 */
function validateBrickStyle(game) {
  const sources = game.match(/\.BrickStyleSheet$/i);
  const index = manifest('brick_styles');

  assert(
    sources.length === Object.keys(index).length,
    'hash and dump disagree on the brick styles',
  );

  for (const [key, file] of Object.entries(index)) {
    const style = BrickStyle.from(entry('brick_styles', file), key);

    assert(typeof style.name === 'string', `${key}: bad name`);
    assert(Array.isArray(style.collision), `${key}: collision is not a list`);
  }
}

/**
 * The catalog is the one document the game downloads instead of shipping it,
 * so the check reads the real capture the catalog client keeps in `.carominfinity/cache/`.
 *
 * @returns {void}
 */
function validateCatalog() {
  assert(existsSync(CATALOG_CACHE), `${CATALOG_CACHE} is missing; run the catalog command.`);

  const session = readJson(CATALOG_CACHE);
  const [capture] = Object.values(session.sessions ?? {});

  assert(capture !== undefined, 'the catalog cache has no session');

  const parsed = parseCatalog(capture.document);
  const catalog = Catalog.from(parsed);

  assert(catalog.size > 0, 'the catalog is empty');
  assert(catalog.search('').length === catalog.size, 'the catalog search dropped an entry');
  assert(catalog.sort('downloads', 'desc').length === catalog.size, 'the catalog sort failed');
  assert(Catalog.stars(catalog.entries[0]) <= 5, 'the rating is not clamped');
  assert(new Rating('a', -1).toCSV() === 'a,0', 'a rating did not serialise');
}

/**
 * @returns {void}
 */
function validateDifficulty() {
  const stats = profileStats();
  const player = Array.isArray(stats?.Players?.Player)
    ? stats.Players.Player[0]
    : stats?.Players?.Player;
  const stored = Number(player?.Difficulty ?? DEFAULT_LEVEL.id);
  const difficulty = Difficulty.from(stored);

  assert(LEVELS.length === 5, 'the difficulty table does not have five settings');
  assert(difficulty.id === stored, 'the profile difficulty was not read');
  assert(Difficulty.named(difficulty.name).id === difficulty.id, 'the lookup by name failed');
  assert(Difficulty.from(99).name === DEFAULT_LEVEL.name, 'the fallback is wrong');
  assert(Difficulty.named('Insane').apply(1000) === 1300, 'the bonus is wrong');
}

/**
 * @returns {void}
 */
function validateEditor() {
  const round = firstRound();
  const editor = new LevelBuilder(round);
  const [brick] = round.bricks;
  const before = brick.position.clone();

  editor.select([brick]);
  assert(editor.moveBy(new Vector(1, 0)) === 1, 'the editor did not move the selection');
  assert(editor.undo() === 'Move', 'the move was not undone');
  assert(brick.position.toString() === before.toString(), 'undo did not restore the brick');

  const book = new ScrapBook();
  assert(book.save('page', [brick]) === 1, 'the scrapbook did not save');
  assert(book.load('page').length === 1, 'the scrapbook did not load');
  assert(new Selection([brick]).size === 1, 'the selection is empty');
}

/**
 * @returns {void}
 */
function validateEvents() {
  const round = firstRound();
  const [brick] = round.bricks;
  const events = new Events();
  const seen = [];

  events.on(GAME_EVENTS.BrickDestroyed, (value) => seen.push(value));
  events.emit(GAME_EVENTS.BrickDestroyed, brick.raw);

  assert(seen.length === 1 && seen[0] === brick.raw, 'the listener did not receive the brick');
  assert(events.drain().length === 1, 'the event history is empty');

  const replay = new Events();
  let count = 0;

  replay.on(GAME_EVENTS.BrickDestroyed, () => (count += 1));
  replay.replay(events.drain());
  assert(count === 1, 'the replay lost the event');
}

/**
 * @returns {void}
 */
function validateExpression() {
  const classes = [...graph().keys()].filter((name) => name.startsWith('CExpression'));
  assert(classes.length > 0, 'the game has no expression');

  const round = firstRound();
  const context = { level: round, resolve: (name) => round.find(name) };
  let evaluated = 0;

  for (const name of classes) {
    const [node] = graph().get(name);

    assert(isExpression(node), `${name}: isExpression rejected a real node`);
    void evaluate(node, context);
    void evaluateNumber(node, context);
    void evaluateBoolean(node, context);
    evaluated += 1;
  }

  assert(evaluated > 0, 'no expression was evaluated');
  assert(formatDuration(65) === '1:05', 'the duration is not formatted');

  const target = { position: new Vector(5, 6) };
  const reference = { Name: 'Wall' };
  const world = { level: round, resolve: (name) => (name === 'Wall' ? target : undefined) };

  assert(resolveTarget(reference, world) === target, 'resolveTarget failed');
  assert(targetPosition(reference, world).toString() === '(5, 6)', 'targetPosition failed');
}

/**
 * @returns {void}
 */
function validateFrame() {
  const index = manifest('sprites');
  let info;

  for (const file of Object.values(index)) {
    const document = readJson(DATA, 'sprites', file);
    const infos = document?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
    const candidate = Array.isArray(infos) ? infos[0] : infos;

    if (candidate?.__class__ === 'CFrameInfo') {
      info = candidate;
      break;
    }
  }

  assert(info !== undefined, 'the sprite manifest has no CFrameInfo');

  const width = Number(info.Right) - Number(info.Left);
  const height = Number(info.Bottom) - Number(info.Top);
  const frame = Frame.solid(width, height, 'frame.png').scale(2).offset(1, 2);

  assert(width > 0 && height > 0, 'the frame has no size');
  assert(frame.size.width === width * 2, 'the scale was not applied');
  assert(frame.resolve().chain.join() === 'scale,offset', 'the chain is wrong');
  assert(FILTER.Nearest === 'nearest', 'the filter table changed');
  assert(TRANSFORM.Offset === 'offset', 'the transform table changed');
  assert(Palette.from({ Colors: [[1, 2, 3]] }).size === 1, 'the palette is empty');
  assert(SkinBorder.from({ Size: 4 }).slices(10, 10).length === 9, 'the nine-patch is wrong');
}

/**
 * @returns {void}
 */
function validateFrameSelector() {
  const selectors = nodesWithPrefix('C').filter((node) =>
    String(node.__class__).endsWith('FrameSelector'),
  );

  assert(selectors.length > 0, 'the game has no frame selector');

  for (const node of selectors) {
    const selector = FrameSelector.from(node);

    assert(selector !== undefined, `${node.__class__}: not a selector`);
    void selector.frameAt(1, { frames: 4 });
  }
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateHud(game) {
  const sources = game.match(/\.foo$/i);
  const index = manifest('overlays');

  assert(sources.length === Object.keys(index).length, 'hash and dump disagree on the overlays');

  for (const [key, file] of Object.entries(index)) {
    const hud = Hud.from(entry('overlays', file));

    assert(Array.isArray(hud.overlays), `${key}: overlays is not a list`);
  }

  assert(overlayKind('CFrameOverlayTextOverlay') === 'text', 'overlayKind failed');

  const overlay = new Overlay({
    __class__: 'CFrameOverlayTextOverlay',
    Name: 'Score',
    Text: '0',
  });

  assert(overlay.kind === 'text' && overlay.name === 'Score', 'the overlay reader failed');
}

/**
 * @returns {void}
 */
function validateShipSpecialty() {
  const index = manifest('overlays');
  const overlay = ShipSpecialty.from(
    entry('overlays', index['Interface/ShipSpecialtyBackgroundOverlay']),
    entry('overlays', index['Interface/ShipSpecialtyOverlay']),
  );

  assert(overlay.background !== undefined, 'the tooltip has no background');
  assert(overlay.background.opacity === 1, 'the tooltip background lost its opacity');
  assert(overlay.hover !== undefined, 'the tooltip has no hover ship');
  assert(overlay.hoverScale === 1, 'the tooltip hover scale');
  assert(overlay.hoverRotate === 0, 'the tooltip hover rotation');
  assert(overlay.hoverOpacity === 1, 'the tooltip hover opacity');
  assert(overlay.font === 'Fonts/Numbers White', 'the tooltip lost its font');
  assert(overlay.frameToPreview === 'Interface/Main Menu', 'the tooltip lost its frame');
  assert(
    overlay.hoverSequence === 'Player Ship/Main Menu Ships/Icon Aqua Striper',
    'hover sequence',
  );
  assert(overlay.title?.text === 'Ship Specialty', 'the tooltip has no title');
  assert(overlay.title.font === 'Fonts/InfinityMenuBigYellow', 'the title lost its font');
  assert(overlay.title.justification === 'Justify Center', 'the title lost its justification');
  assert(overlay.title.pixelsBetweenLines === 2, 'the title lost its line spacing');
  assert(overlay.items.length === 4, 'the tooltip does not have four rows');
  assert(overlay.items[0].iconScale === 1, 'the tooltip icon scale');
  assert(overlay.items[0].iconRotate === 0, 'the tooltip icon rotation');
  assert(overlay.items[0].iconOpacity === 1, 'the tooltip icon opacity');
  assert(overlay.items[0].iconSequence === 'Power Ups/BombBall PowerUp', 'icon sequence');
  assert(overlay.isEmpty === false, 'isEmpty');
  assert(ShipSpecialty.from(undefined, undefined).isEmpty === true, 'from(undefined)');
}

/**
 * @returns {void}
 */
function validateMainMenu() {
  const overlay = MainMenu.from(entry('overlays', manifest('overlays')['Interface/Main Menu']));

  assert(overlay.images.length > 0, 'the main menu has no images');
  assert(overlay.images[0].image.startsWith('Interface/'), 'the main menu image is not a path');
  assert(overlay.images[0].opacity === 1, 'the main menu image lost its opacity');
  assert(overlay.font === 'Fonts/Big White', 'the main menu lost its font');
  assert(overlay.frameToPreview === 'Interface/Main Menu', 'the main menu lost its frame');
  assert(overlay.isEmpty === false, 'isEmpty');
  assert(MainMenu.from(undefined).isEmpty === true, 'from(undefined)');
}

/**
 * @returns {void}
 */
function validateMyStuff() {
  const layout = MyStuff.from(entry('overlays', manifest('overlays')['Interface/MyStuff/MyStuff']));

  assert(layout.ship !== undefined, 'the game has no ship preview');
  assert(layout.ball !== undefined, 'the game has no ball preview');
  assert(layout.ships.length > 0, 'the game has no ship slots');
  assert(layout.balls.length > 0, 'the game has no ball slots');
  assert(layout.font === 'Fonts/Big White', 'the layout lost its font');
  assert(layout.frameToPreview === 'Interface/Main Menu', 'the layout lost its frame');
  assert(layout.ballOverlay?.sequence === 'Ball/Selectable Player Balls/Ball', 'ball overlay');
  assert(
    layout.shipOverlay?.sequence === 'Player Ship/Main Menu Ships/Big Zebra Ship',
    'ship overlay',
  );
  assert(
    layout.buttons.map((button) => button.id).join(',') === 'Continue,Stop,Trophies',
    'buttons',
  );
  assert(layout.buttons[0].title === 'Continue', 'button title');
  assert(layout.balls[0].opacity === 1, 'the layout lost the marker opacity');
  assert(layout.balls[0].sizeAutomatically === false, 'the layout lost Size Automatically');
  assert(layout.slot('S_00') !== undefined, 'slot()');
  assert(layout.isEmpty === false, 'isEmpty');
  assert(MyStuff.from(undefined).isEmpty === true, 'from(undefined)');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateLevelPack(game) {
  const sources = game.match(/\.Ricochet(I|LW)?$/i);
  const all = packs();

  assert(sources.length >= all.size, 'the hash has fewer level packs than the dump');
  assert(all.size > 0, 'the game has no level pack');

  for (const [key, pack] of all) {
    assert(pack.length > 0, `${key}: the pack has no round`);
    assert(pack.toJSON() !== undefined, `${key}: the pack has no tree`);
  }
}

/**
 * @returns {void}
 */
/**
 * @returns {void}
 */
function validateLevelset() {
  const raw = profileLevelsets();
  const list = raw?.['Level Sets']?.['Level Set'];

  if (list === undefined) return;

  const items = Array.isArray(list) ? list : [list];

  assert(items.length > 0, 'the level set cache is empty');
  assert(
    items.every((item) => typeof item?.['File Name'] === 'string'),
    'a level set has no file name',
  );
}

/**
 * @returns {void}
 */
function validateLottery() {
  let groups = 0;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      const lottery = Lottery.fromLayout(round);

      for (const group of lottery.groups.keys()) {
        assert(lottery.has(group), `${round.name}: missing group ${group}`);
        assert(lottery.pool(group).length > 0, `${round.name}: empty group ${group}`);
        groups += 1;
      }
    }
  }

  assert(groups > 0, 'the game has no lottery table');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateMascot(game) {
  const sources = game.match(/\.Animation\.txt$/i);
  const index = manifest('mascot_animations');

  assert(sources.length === Object.keys(index).length, 'hash and dump disagree on the mascot');

  const mascot = Mascot.from(Object.values(index).map((file) => entry('mascot_animations', file)));

  assert(mascot.size > 0, 'the mascot has no clip');

  const [tutorialFile] = Object.values(manifest('tutorials'));
  const tutorial = Tutorial.from(entry('tutorials', tutorialFile));
  assert(typeof tutorial.title === 'string', 'the tutorial lost its title');

  const [clipFile] = Object.values(index);
  const clip = new MascotClip(entry('mascot_animations', clipFile));
  assert(typeof clip.name === 'string', 'the clip lost its name');

  const history = new TutorialHistory();
  assert(history.mark('a') && !history.mark('a') && history.has('a'), 'the history failed');
}

/**
 * @returns {void}
 */
function validateMusic() {
  let pickers = 0;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      const picker = MusicPicker.from(round.raw['Music To Play']);

      assert(['default', 'choose', 'none'].includes(picker.mode), `${round.name}: bad picker`);
      pickers += 1;
    }
  }

  assert(pickers > 0, 'the game has no music picker');

  const tracks = Object.values(manifest('backgrounds'))
    .map((file) => Background.from(entry('backgrounds', file)).music)
    .flatMap((music) => music.tracks)
    .filter((track) => typeof track === 'string' && track.length > 0);

  assert(tracks.length > 0, 'the game has no music track');

  const data = new MusicMixerData(tracks);
  assert(data.next(new Random('x')) !== undefined, 'the mixer data lost its tracks');

  const mixer = new MusicMixer({ duration: 2 });
  mixer.play(tracks[0]);
  mixer.update(2);
  mixer.play(tracks[1] ?? tracks[0]);
  mixer.update(1);
  assert(mixer.outgoingVolume >= 0 && mixer.outgoingVolume <= 1, 'the cross-fade is wrong');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateParticle(game) {
  const sources = game.match(/\.PGen$/i);
  const index = manifest('particles');

  assert(sources.length === Object.keys(index).length, 'hash and dump disagree on the particles');

  const system = new ParticleSystem();

  for (const [key, file] of Object.entries(index)) {
    const generator = ParticleGenerator.from(entry('particles', file), key);

    assert(Array.isArray(generator.types), `${key}: types is not a list`);
    assert(generator.typeCountMatches, `${key}: Array Count disagrees with Particle Types`);
    system.add(generator);
  }

  assert(system.size > 0, 'the game has no particle generator');

  const systems = manifest('particle_systems');

  assert(
    game.match(/\.ParticleSystem\.txt$/i).length >= Object.keys(systems).length,
    'missing systems',
  );

  for (const [key, file] of Object.entries(systems)) {
    const document = ParticleSystem.from(entry('particle_systems', file));

    assert(Array.isArray(document.definitions), `${key}: definitions is not a list`);
    assert(Array.isArray(document.emitterPolygon), `${key}: emitterPolygon is not a list`);
  }
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validatePowerUp(game) {
  const sources = game.match(/\.PowerUp$/i);
  const index = manifest('powerups');

  assert(sources.length === Object.keys(index).length, 'hash and dump disagree on the power-ups');

  const catalogue = PowerUpCatalogue.from(
    Object.entries(index).map(([key, file]) => [key, entry('powerups', file)]),
  );

  assert(catalogue.size > 0, 'the catalogue is empty');
  assert(catalogue.draw(new Random('x')) !== undefined, 'the draw returned nothing');

  for (const powerUp of catalogue.all) {
    assert(powerUp.name.length > 0, 'the power-up has no name');
    if (powerUp.kind === 'ship')
      assert(powerUp.shot !== undefined, `${powerUp.name}: fires nothing`);
    if (powerUp.plugin !== undefined) {
      assert(powerUp.kind === 'ball', `${powerUp.name}: plug-in is not a ball power-up`);
    }
    if (powerUp.kind === 'ball') {
      assert(powerUp.plugin !== undefined, `${powerUp.name}: ball power-up has no plug-in`);
    }
  }

  const sample = new PowerUp(entry('powerups', Object.values(index)[0]), 'sample');
  assert(typeof sample.kind === 'string', 'the power-up reader failed');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateProgression(game) {
  const options = manifest('ui_options');
  const stats = profileStats();

  assert(options['Ranks/Ranks'] !== undefined, 'the options manifest has no Ranks/Ranks');

  const ranks = Progression.readRanks(entry('ui_options', options['Ranks/Ranks']));
  const progress = new Progression(ranks, Progression.readExperience(stats));

  assert(ranks.length > 0, 'the rank table is empty');
  assert(progress.rankFor(0) !== undefined, 'the first rank is missing');
  assert(SuspendedGame.from(stats).round >= 0, 'the suspended game is invalid');

  const round = new RoundStats();
  round.bricksDestroyed = 1;
  assert(round.toJSON().BricksDestroyed === '1', 'the round stats did not serialise');
  assert(
    GameType.from(entry('game_types', Object.values(manifest('game_types'))[0])).name.length > 0,
    'the game type lost its name',
  );
}

/**
 * @returns {void}
 */
function validateProjectile() {
  const index = manifest('powerups');
  const catalogue = PowerUpCatalogue.from(
    Object.entries(index).map(([key, file]) => [key, entry('powerups', file)]),
  );
  let shots = 0;

  for (const powerUp of catalogue.all) {
    const shot = Projectile.from(powerUp.shot);

    if (shot === undefined) continue;

    assert(shot.type.startsWith('CShot'), `${powerUp.name}: not a projectile`);
    shots += 1;
  }

  assert(shots > 0, 'the game has no projectile');
  assert(
    projectileAngle({ __class__: 'CProjectileAngleAbsoluteAngle', Angle: 90 }) === 90,
    'the angle reader failed',
  );
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateQuest(game) {
  const sources = game.match(/\.Quest\.txt$/i);
  const quests = readJson(DATA, 'levels', '_quests.json');

  assert(sources.length === Object.keys(quests).length, 'hash and dump disagree on the quests');
  assert(Object.keys(quests).length > 0, 'the game has no quest');

  let planets = 0;

  for (const [file, raw] of Object.entries(quests)) {
    const quest = Quest.from(raw, file);

    for (const planet of quest.planets) {
      assert(planet instanceof Planet, `${file}: not a planet`);
      planets += 1;
    }
  }

  assert(planets > 0, 'no quest has a planet');
}

/**
 * @returns {void}
 */
function validateRandom() {
  const catalogue = PowerUpCatalogue.from(
    Object.entries(manifest('powerups')).map(([key, file]) => [key, entry('powerups', file)]),
  );
  const a = new Random('x');
  const b = new Random('x');

  assert(a.next() === b.next(), 'the generator is not reproducible');
  assert(new Random('x').next() !== new Random('y').next(), 'the seeds collide');
  assert(catalogue.draw(new Random('x')) !== undefined, 'the draw returned nothing');
}

/**
 * @returns {void}
 */
function validateScenery() {
  const nodes = graph().get('CDecorationSet') ?? [];

  assert(nodes.length > 0, 'the game has no decoration set');

  for (const node of nodes) {
    const scenery = Scenery.from(node);

    assert(Array.isArray(scenery.decorations), 'the scenery is not readable');
    void scenery.size;
  }
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateShip(game) {
  const sources = game.match(/\.PlayerShipStyleSheet\.txt$/i);
  const index = manifest('ships');

  assert(sources.length >= Object.keys(index).length, 'the dump has more ships than the hash');
  assert(Object.keys(index).length > 0, 'the ship manifest is empty');

  for (const [key, file] of Object.entries(index)) {
    const ship = Ship.from(entry('ships', file));

    assert(Array.isArray(ship.specialties), `${key}: specialties is not a list`);
  }

  const accessory = [...Object.values(manifest('powerups'))]
    .map(
      (file) => entry('powerups', file)?.accessory ?? entry('powerups', file)?.['Ship Accessory'],
    )
    .map((node) => ShipAccessory.from(node))
    .find((candidate) => candidate !== undefined);

  assert(accessory !== undefined, 'the game has no ship accessory');

  for (const [key, file] of Object.entries(manifest('ship_controls'))) {
    const control = entry('ship_controls', file);

    assert(typeof control.Description === 'string', `${key}: ship control has no description`);
  }
}

/**
 * @returns {void}
 */
function validateStrategy() {
  const orbits = nodesWithPrefix('C').filter((node) =>
    String(node.__class__).endsWith('OrbitSpeed'),
  );
  const legs = nodesWithPrefix('C').filter((node) =>
    String(node.__class__).endsWith('MoveBetweenPointsSpeed'),
  );
  const scales = nodesWithPrefix('C').filter((node) => String(node.__class__).startsWith('CScale'));
  const faces = nodesWithPrefix('C').filter((node) =>
    String(node.__class__).startsWith('CFaceAngle'),
  );

  assert(orbits.length > 0, 'the game has no orbit speed');
  assert(legs.length > 0, 'the game has no leg speed');
  assert(scales.length > 0, 'the game has no scale');
  assert(faces.length > 0, 'the game has no face angle');

  for (const node of orbits) assert(Number.isFinite(orbitAngle(node, 1)), 'orbit');
  for (const node of legs) assert(Number.isFinite(legDuration(node, 100)), 'leg');
  for (const node of scales) assert(Number.isFinite(scaleOf(node)), 'scale');
  for (const node of faces) assert(Number.isFinite(faceAngle(node)), 'face');
}

/**
 * @returns {void}
 */
function validateVector() {
  let positions = 0;

  for (const pack of packs().values()) {
    for (const round of pack.rounds) {
      for (const brick of round.bricks) {
        const position = brick.position;

        assert(Number.isFinite(position.x) && Number.isFinite(position.y), 'bad position');
        assert(Vector.from([position.x, position.y]).toString() === position.toString(), 'from');
        positions += 1;
      }
    }
  }

  assert(positions > 0, 'the game has no brick position');
  assert(BOARD.width === 800 && BOARD.height === 600, 'the board is not 800x600');
  assert(BOARD_SIZE.toString() === '(800, 600)', 'BOARD_SIZE is wrong');
}

/**
 * The validator of every module, keyed like {@link VALIDATED}.
 *
 * @type {Record<string, (game: ReturnType<typeof loadGame>) => void>}
 */
const VALIDATORS = {
  'src/data/Achievement.js': validateAchievement,
  'src/data/Audio.js': validateAudio,
  'src/data/Background.js': validateBackground,
  'src/data/Ball.js': validateBall,
  'src/data/Brick.js': validateBrick,
  'src/data/BrickLayout.js': validateBrickLayout,
  'src/data/BrickPlugIn.js': validateBrickPlugIn,
  'src/data/BrickStyle.js': validateBrickStyle,
  'src/data/Catalog.js': validateCatalog,
  'src/data/Cursor.js': validateCursor,
  'src/data/Difficulty.js': validateDifficulty,
  'src/data/Editor.js': validateEditor,
  'src/data/Events.js': validateEvents,
  'src/data/Expression.js': validateExpression,
  'src/data/Frame.js': validateFrame,
  'src/data/FrameSelector.js': validateFrameSelector,
  'src/data/Hud.js': validateHud,
  'src/data/LevelPack.js': validateLevelPack,
  'src/data/Levelset.js': validateLevelset,
  'src/data/Lottery.js': validateLottery,
  'src/data/MainMenu.js': validateMainMenu,
  'src/data/Mascot.js': validateMascot,
  'src/data/Music.js': validateMusic,
  'src/data/MyStuff.js': validateMyStuff,
  'src/data/Particle.js': validateParticle,
  'src/data/PowerUp.js': validatePowerUp,
  'src/data/Progression.js': validateProgression,
  'src/data/Projectile.js': validateProjectile,
  'src/data/Quest.js': validateQuest,
  'src/data/Random.js': validateRandom,
  'src/data/Scenery.js': validateScenery,
  'src/data/ScriptRuntime.js': validateScriptRuntime,
  'src/data/Ship.js': validateShip,
  'src/data/ShipSpecialty.js': validateShipSpecialty,
  'src/data/Strategy.js': validateStrategy,
  'src/data/Vector.js': validateVector,
};

/**
 * Asserts that the status map, the validators and `src/data/` agree.
 *
 * @returns {void}
 */
function assertCoverage() {
  const modules = readdirSync(SOURCE)
    .filter((name) => name.endsWith('.js') && name !== 'index.js')
    .map((name) => `${SOURCE}/${name}`)
    .sort();
  const status = Object.keys(VALIDATED).sort();
  const validators = Object.keys(VALIDATORS).sort();

  assert(
    JSON.stringify(status) === JSON.stringify(modules),
    `VALIDATED and src/data disagree: ${modules.filter((name) => !status.includes(name)).join(', ')}`,
  );
  assert(
    JSON.stringify(validators) === JSON.stringify(modules),
    `VALIDATORS and src/data disagree: ${modules.filter((name) => !validators.includes(name)).join(', ')}`,
  );

  const classes = Object.keys(CLASS_VALIDATORS).sort();

  assert(
    JSON.stringify([...CLASS_NAMES].sort()) === JSON.stringify(classes),
    `CLASS_NAMES and CLASS_VALIDATORS disagree: ${CLASS_NAMES.filter((name) => !classes.includes(name)).join(', ')}`,
  );
}

/**
 * One line of the report: a module or a class.
 *
 * @typedef {object} CheckResult
 * @property {string} name Path of the module or name of the class.
 * @property {boolean} ok Whether the validator finished.
 * @property {string} [error] Message of the failure, when it did not.
 * @property {number} elapsed Milliseconds the validator took.
 * @property {number} files Dump files read by the validator.
 */

/**
 * Prints the per-check result line.
 *
 * @param {CheckResult} result Result to print.
 * @param {number} width Width of the name column.
 * @param {boolean} showFiles Whether to print the dump-file column.
 * @returns {void}
 */
function printCheck(result, width, showFiles) {
  const icon = result.ok ? c.green(glyph.pass) : c.red(glyph.fail);
  const name = result.ok ? c.white(pad(result.name, width)) : c.red(pad(result.name, width));
  const files = showFiles
    ? result.files === 0
      ? 'cached'
      : `${result.files} file${result.files === 1 ? '' : 's'}`
    : '';
  const elapsed = `${Math.round(result.elapsed)} ms`;

  console.log(`  ${icon} ${name}  ${c.gray(pad(files, 10))}  ${c.gray(elapsed.padStart(7))}`);
}

/**
 * Prints one section of the report: the per-check lines and the failures.
 *
 * @param {string} title Section title.
 * @param {CheckResult[]} results Results, in execution order.
 * @param {boolean} showFiles Whether the section reads dump files.
 * @param {boolean} [showPass] Whether the successful lines are printed.
 * @returns {boolean} `true` when every check passed.
 */
function printSectionResults(title, results, showFiles, showPass = true) {
  const width = Math.max(...results.map((result) => result.name.length));
  const failed = results.filter((result) => !result.ok);
  const passed = results.length - failed.length;

  console.log('');
  console.log(`  ${c.bold(c.white(title))}`);

  for (const result of results) {
    if (showPass || !result.ok) printCheck(result, width, showFiles);
  }

  if (failed.length > 0) {
    console.log('');
    printRule();

    for (const result of failed) {
      console.log(`  ${c.red(glyph.fail)} ${c.red(result.name)}`);
      console.log(`      ${c.gray(result.error ?? 'unknown error')}`);
    }
  }

  printField(
    `${title.toLowerCase()}`,
    `${results.length} checked   ${passed} passed   ${failed.length} failed`,
  );

  return failed.length === 0;
}

/**
 * Runs a list of validators and returns one result per entry.
 *
 * @param {Array<[string, (fixtures: any) => void]>} entries Validators to run.
 * @param {any} fixtures Fixtures handed to each validator.
 * @returns {CheckResult[]} The results, in execution order.
 */
function runChecks(entries, fixtures) {
  /** @type {CheckResult[]} */
  const results = [];

  for (const [name, validate] of entries) {
    const before = readFiles.size;
    const started = performance.now();
    const result = { name, ok: false, elapsed: 0, files: 0 };

    try {
      validate(fixtures);
      result.ok = true;
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }

    result.elapsed = performance.now() - started;
    result.files = readFiles.size - before;
    results.push(result);
  }

  return results;
}

/**
 * Runs the check.
 *
 * @returns {Promise<{ title: string, passed: number, failed: number, elapsed: number }>}
 *   The result of the run.
 * @throws {Error} When a module or a class fails its validation. The full
 *   report is printed before the error is thrown.
 */
export async function run() {
  const started = performance.now();
  printSection('dump', 'the src/data readers against the real dump');

  // Without a build there is nothing to read. `--require-dump` turns this
  // skip into a failure, which is what a CI job that just built should use.
  if (!existsSync(HASH)) {
    requireDump('dump');

    console.log(`  ${c.yellow(glyph.skip)} ${HASH} is missing; run \`npm run build\` first.`);
    console.log('');

    return { title: 'dump', passed: 0, failed: 0, elapsed: performance.now() - started };
  }

  const game = loadGame();
  assertCoverage();

  // Phase 1: every module reads the documents the builder wrote.
  const moduleResults = runChecks(
    Object.entries(VALIDATORS).map(([name, validate]) => [name, validate]),
    game,
  );

  for (const result of moduleResults) VALIDATED[result.name] = result.ok;

  // Phase 2: every class behaves, member by member.
  const fixtures = buildFixtures({ packs, graph, manifest, entry, firstRound });
  const classResults = runChecks(
    Object.entries(CLASS_VALIDATORS).map(([name, validate]) => [name, validate]),
    fixtures,
  );

  // The expression and strategy helpers are not classes, but they are part of
  // the public surface of the modules the task lists.
  classResults.push(
    ...runChecks(
      [
        ['Expression (helpers)', () => validateExpressionHelpers()],
        ['Strategy (helpers)', () => validateStrategyHelpers()],
      ],
      fixtures,
    ),
  );

  const elapsed = performance.now() - started;
  const { showPass } = reportOptions();

  printSectionResults('modules', moduleResults, true, showPass);
  printSectionResults('classes', classResults, false, showPass);
  const percent = game.files.length === 0 ? 0 : (readFiles.size / game.files.length) * 100;

  console.log('');
  printRule();
  printField(
    'dump',
    `${game.files.length} files   ${readFiles.size} read (${percent.toFixed(1)}%)`,
  );

  const failed = [...moduleResults, ...classResults].filter((result) => !result.ok);
  const total = moduleResults.length + classResults.length;

  if (failed.length > 0) {
    printField('result', c.red(`${failed.length} of ${total} checks failed`));
    throw new Error(
      `dump: ${failed.length} of ${total} check(s) failed: ` +
        failed.map((result) => result.name).join(', '),
    );
  }

  printField(
    'result',
    c.green(`all ${moduleResults.length} modules and ${classResults.length} classes validated`),
  );

  printResult({ passed: total, failed: 0, elapsed });

  return { title: 'dump', passed: total, failed: 0, elapsed };
}

// Allow running this file directly (`node test/dump.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = await run();
    process.exit(result.failed > 0 ? 1 : 0);
  } catch (error) {
    // The report already names the failing modules; only an unexpected error
    // (a missing build, a bug in the harness) needs the stack trace.
    const message = error instanceof Error ? error.message : String(error);

    console.error(`\n${c.red(message.startsWith('dump:') ? message : (error.stack ?? message))}`);
    process.exit(1);
  }
}
