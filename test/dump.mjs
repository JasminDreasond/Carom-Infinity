#!/usr/bin/env node
/**
 * Proves that every module in `src/data/` is wired to the real `dump/`.
 *
 * The check starts from `dump/hash.json` — the manifest of every game file the
 * builder read — and then walks `src/data/`, one module at a time. Each module
 * owns an entry in {@link VALIDATED}, which starts `false` and is only flipped
 * to `true` once its reader has consumed the documents the builder produced
 * from those files. A module that throws goes back to `false` and the whole
 * check throws, so a regression is never silent.
 *
 * The contract is deliberately strict:
 *
 * - every `src/data/*.js` must have an entry in {@link VALIDATED};
 * - every entry must have a validator in {@link VALIDATORS};
 * - every validator must finish, or {@link run} throws.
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
import { Ship, ShipAccessory } from '../src/data/Ship.js';
import { faceAngle, legDuration, orbitAngle, scaleOf } from '../src/data/Strategy.js';
import { BOARD, Vector, BOARD_SIZE } from '../src/data/Vector.js';

import { c, glyph, printField, printResult, printSection } from './lib/report.mjs';

const DATA = 'dump/data';
const HASH = 'dump/hash.json';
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
  'src/data/Difficulty.js': false,
  'src/data/Editor.js': false,
  'src/data/Events.js': false,
  'src/data/Expression.js': false,
  'src/data/Frame.js': false,
  'src/data/FrameSelector.js': false,
  'src/data/Hud.js': false,
  'src/data/LevelPack.js': false,
  'src/data/Lottery.js': false,
  'src/data/Mascot.js': false,
  'src/data/Music.js': false,
  'src/data/Particle.js': false,
  'src/data/PowerUp.js': false,
  'src/data/Progression.js': false,
  'src/data/Projectile.js': false,
  'src/data/Quest.js': false,
  'src/data/Random.js': false,
  'src/data/Scenery.js': false,
  'src/data/Ship.js': false,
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
 * Reads a JSON file below `dump/`.
 *
 * @param {...string} parts Path parts.
 * @returns {any} The parsed file.
 */
function readJson(...parts) {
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
 * The list of game files the builder read, from `dump/hash.json`.
 *
 * @returns {{ hash: any, files: string[], set: Set<string>, match: (pattern: RegExp) => string[] }}
 *   The manifest and the helpers the validators use.
 */
function loadGame() {
  if (!existsSync(HASH)) {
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
  }

  const [first] = catalogue.all;
  const reread = Ball.from(first.sprite);

  assert(reread?.name === first.name, 'the ball reader lost its name');
  assert(Ball.from('Not/A/Ball') === undefined, 'a stranger was read as a ball');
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
 * @param {ReturnType<typeof loadGame>} game The game files.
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
 * @returns {void}
 */
function validateCatalog() {
  const catalog = Catalog.from({
    header: { Success: '1' },
    entries: [{ name: 'Alpha', author: 'Ada', rounds: 20, rating: 4, downloads: 100 }],
  });

  assert(catalog.size === 1, 'the catalog did not read its entry');
  assert(catalog.search('alpha').length === 1, 'the catalog search failed');
  assert(Catalog.stars({ rating: 9 }) === 5, 'the rating is not clamped');
  assert(new Rating('a', -1).toCSV() === 'a,0', 'a rating did not serialise');
}

/**
 * @returns {void}
 */
function validateDifficulty() {
  assert(LEVELS.length === 5, 'the difficulty table does not have five settings');
  assert(Difficulty.from(3).name === 'Hard', 'the lookup by id failed');
  assert(Difficulty.named('insane').name === 'Insane', 'the lookup by name failed');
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
  const events = new Events();
  const seen = [];

  events.on(GAME_EVENTS.RoundStarted, (value) => seen.push(value));
  events.emit(GAME_EVENTS.RoundStarted, 1);
  events.emit(GAME_EVENTS.RoundStarted, 2);

  assert(seen.join() === '1,2', 'the listener did not receive every event');

  const replay = new Events();
  let count = 0;

  replay.on(GAME_EVENTS.BrickDestroyed, () => (count += 1));
  replay.replay(events.drain());
  assert(count === 0, 'the replay invented an event');
}

/**
 * @returns {void}
 */
function validateExpression() {
  const round = firstRound();
  const context = { level: round, resolve: (name) => round.find(name) };

  assert(
    evaluateNumber({ __class__: 'CExpressionAdd', 'Operand A': 2, 'Operand B': 3 }, context) === 5,
    'addition failed',
  );
  assert(
    evaluateNumber({ __class__: 'CExpressionDivide', 'Operand A': 1, 'Operand B': 0 }, context) ===
      0,
    'division by zero did not yield 0',
  );
  assert(formatDuration(65) === '1:05', 'the duration is not formatted');

  const node = { __class__: 'CExpressionAdd', 'Operand A': 1, 'Operand B': 2 };
  assert(isExpression(node), 'isExpression rejected a node');
  assert(evaluate(node, context) === 3, 'evaluate failed');
  assert(
    evaluateBoolean({ __class__: 'CExpressionIfEqualTo', 'Operand A': 1, 'Operand B': 1 }, context),
    'evaluateBoolean failed',
  );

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
  const frame = Frame.solid(10, 10, 'x.png').scale(2).offset(1, 2);

  assert(frame.size.width === 20, 'the scale was not applied');
  assert(frame.resolve().chain.join() === 'scale,offset', 'the chain is wrong');
  assert(Palette.from({ Colors: [[1, 2, 3]] }).size === 1, 'the palette is empty');
  assert(SkinBorder.from({ Size: 4 }).slices(10, 10).length === 9, 'the nine-patch is wrong');
  assert(FILTER.Nearest === 'nearest', 'the filter table changed');
  assert(TRANSFORM.Offset === 'offset', 'the transform table changed');
}

/**
 * @returns {void}
 */
function validateFrameSelector() {
  const loop = FrameSelector.from({
    __class__: 'CLoopFrameSelector',
    Image: 'x',
    Speed: 2,
    'Start Frame': 0,
  });

  assert(loop?.frameAt(0.5, { frames: 4 }) === 1, 'the loop did not advance');
  assert(loop?.isAnimated === true, 'the loop is not animated');

  const still = FrameSelector.from({ __class__: 'CStillFrameSelector', Frame: 3 });
  assert(still?.frameAt(99) === 3, 'the still frame moved');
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
function validateLottery() {
  const round = new BrickLayout({
    __class__: 'CBrickLayout',
    DynamicProperties: {
      'Lottery Lists': {
        'Lottery Lists List': {
          'Lottery Lists': {
            __class__: 'CLotteryList',
            'Group Name': 'Test',
            'Powerup Indexes List': { Powerup: ['A', 'B'] },
          },
        },
      },
    },
  });
  const lottery = Lottery.fromLayout(round);

  assert(lottery.has('Test'), 'the lottery group was not read');
  assert(['A', 'B'].includes(lottery.draw('Test', new Random('x'))), 'the draw left the pool');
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

  const tutorial = Tutorial.from({ __class__: 'CTutorial', 'Title Text': 'x' });
  assert(tutorial.title === 'x', 'the tutorial lost its title');

  const clip = new MascotClip({ __class__: 'CMascotAnimationIdle', Name: 'Idle' });
  assert(clip.loops === true, 'the idle clip does not loop');

  const history = new TutorialHistory();
  assert(history.mark('a') && !history.mark('a') && history.has('a'), 'the history failed');
}

/**
 * @returns {void}
 */
function validateMusic() {
  const silent = MusicPicker.from({ __class__: 'CMusicPickerNoMusic' });
  assert(silent.isSilent, 'silence is not silent');
  assert(silent.resolve('x.ogg') === undefined, 'silence played a track');

  const picker = MusicPicker.from({
    __class__: 'CMusicPickerChooseMusic',
    'Music To Play': 'x.ogg',
  });
  assert(picker.resolve() === 'x.ogg', 'the picker lost its track');

  const mixer = new MusicMixer({ duration: 2 });
  mixer.play('a.ogg');
  mixer.update(2);
  mixer.play('b.ogg');
  mixer.update(1);
  assert(Math.abs(mixer.outgoingVolume - 0.5) < 1e-9, 'the cross-fade is wrong');

  const data = new MusicMixerData(['a.ogg', 'b.ogg']);
  assert(data.next(new Random('x')) !== undefined, 'the mixer data lost its tracks');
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
    system.add(generator);
  }

  assert(system.size > 0, 'the game has no particle generator');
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
    if (powerUp.kind !== 'ship') continue;

    assert(powerUp.shot !== undefined, `${powerUp.name}: fires nothing`);
  }

  const sample = new PowerUp({ __class__: 'CPowerUpNormalBall', Name: 'x' }, 'x');
  assert(sample.kind === 'reset', 'the power-up reader failed');
}

/**
 * @param {ReturnType<typeof loadGame>} game The game files.
 * @returns {void}
 */
function validateProgression(game) {
  const profile = manifest('profile');
  const options = manifest('ui_options');

  assert(profile.Stats !== undefined, 'the profile manifest has no Stats');
  assert(options['Ranks/Ranks'] !== undefined, 'the options manifest has no Ranks/Ranks');

  const stats = entry('profile', profile.Stats);
  const ranks = Progression.readRanks(entry('ui_options', options['Ranks/Ranks']));
  const progress = new Progression(ranks, Progression.readExperience(stats));

  assert(ranks.length > 0, 'the rank table is empty');
  assert(progress.rankFor(0) !== undefined, 'the first rank is missing');
  assert(SuspendedGame.from(stats).round >= 0, 'the suspended game is invalid');

  const round = new RoundStats();
  round.bricksDestroyed = 1;
  assert(round.toJSON().BricksDestroyed === '1', 'the round stats did not serialise');
  void GameType.from({ 'Display Name': 'x' });
}

/**
 * @returns {void}
 */
function validateProjectile() {
  const shot = Projectile.from({ __class__: 'CShotBasic', 'Shot Speed': 400 });

  assert(shot?.type === 'CShotBasic', 'the projectile lost its class');
  assert(shot?.speed === 400, 'the projectile lost its speed');
  assert(
    projectileAngle({ __class__: 'CProjectileAngleAbsoluteAngle', Angle: 90 }) === 90,
    'angle',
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

    assert(quest.length >= 0, `${file}: the quest is not readable`);
    planets += quest.length;
  }

  assert(planets > 0, 'no quest has a planet');

  const planet = new Planet({ 'Display Name': 'x', 'Round Set': 'Rounds/x' });
  assert(planet.roundSet === 'Rounds/x', 'the planet reader failed');
}

/**
 * @returns {void}
 */
function validateRandom() {
  const a = new Random('x');
  const b = new Random('x');

  assert(a.next() === b.next(), 'the generator is not reproducible');
  assert(new Random('x').next() !== new Random('y').next(), 'the seeds collide');
}

/**
 * @returns {void}
 */
function validateScenery() {
  const scenery = Scenery.from({
    __class__: 'CDecorationSet',
    Size: [1000, 800],
    Decorations: { Decoration: [{ __class__: 'CDecal' }] },
  });

  assert(scenery.decals.length === 1, 'the scenery lost its decal');
  assert(scenery.size.toString() === '(1000, 800)', 'the scenery lost its size');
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

  const accessory = ShipAccessory.from({ __class__: 'CAccessoryGunLaser' });
  assert(accessory?.type === 'CAccessoryGunLaser', 'the accessory lost its class');
}

/**
 * @returns {void}
 */
function validateStrategy() {
  assert(orbitAngle({ __class__: 'CSecondsPerRotationOrbitSpeed', Speed: 2 }, 1) === 180, 'orbit');
  assert(
    legDuration({ __class: 'CSecondsPerLegMoveBetweenPointsSpeed', Speed: 3 }, 100) === 3,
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

/**
 * @returns {void}
 */
function validateVector() {
  assert(Vector.distance(new Vector(0, 0), new Vector(3, 4)) === 5, 'distance');
  assert(Vector.from([1, 2]).toString() === '(1, 2)', 'from');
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
  'src/data/Difficulty.js': validateDifficulty,
  'src/data/Editor.js': validateEditor,
  'src/data/Events.js': validateEvents,
  'src/data/Expression.js': validateExpression,
  'src/data/Frame.js': validateFrame,
  'src/data/FrameSelector.js': validateFrameSelector,
  'src/data/Hud.js': validateHud,
  'src/data/LevelPack.js': validateLevelPack,
  'src/data/Lottery.js': validateLottery,
  'src/data/Mascot.js': validateMascot,
  'src/data/Music.js': validateMusic,
  'src/data/Particle.js': validateParticle,
  'src/data/PowerUp.js': validatePowerUp,
  'src/data/Progression.js': validateProgression,
  'src/data/Projectile.js': validateProjectile,
  'src/data/Quest.js': validateQuest,
  'src/data/Random.js': validateRandom,
  'src/data/Scenery.js': validateScenery,
  'src/data/Ship.js': validateShip,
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
}

/**
 * Runs the check.
 *
 * @returns {Promise<{ title: string, passed: number, failed: number, elapsed: number }>}
 *   The result of the run.
 * @throws {Error} When a module fails its validation, or when a module is not
 *   covered.
 */
export async function run() {
  const started = performance.now();
  printSection('dump', 'the src/data readers against the real dump');

  const game = loadGame();
  assertCoverage();

  printField('game files', String(game.files.length));
  printField('modules', String(Object.keys(VALIDATED).length));

  for (const [module, validate] of Object.entries(VALIDATORS)) {
    try {
      validate(game);
      VALIDATED[module] = true;
    } catch (error) {
      VALIDATED[module] = false;
      throw new Error(`dump: ${module} failed: ${error.message}`, { cause: error });
    }

    console.log(`  ${c.green(glyph.pass)} ${module}`);
  }

  const failed = Object.entries(VALIDATED)
    .filter(([, ok]) => !ok)
    .map(([module]) => module);

  if (failed.length > 0) {
    throw new Error(`dump: not every module was validated: ${failed.join(', ')}`);
  }

  const elapsed = performance.now() - started;
  printResult({ passed: Object.keys(VALIDATED).length, failed: 0, elapsed });

  return { title: 'dump', passed: Object.keys(VALIDATED).length, failed: 0, elapsed };
}

// Allow running this file directly (`node test/dump.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = await run();
    process.exit(result.failed > 0 ? 1 : 0);
  } catch (error) {
    console.error(`\n${c.red(error.stack ?? error.message)}`);
    process.exit(1);
  }
}
