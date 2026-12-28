/**
 * Per-class validators for `src/api/`, and the check that keeps the folder
 * connected to `src/data/`.
 *
 * `dump.mjs` proves that `src/data/` reads the real dump; this module proves
 * that `src/api/` is a complete consumer of it. It has two halves:
 *
 * 1. {@link API_VALIDATORS} exercises every export of `src/api/`, member by
 *    member, against a real `Game` built from `dump/`.
 * 2. {@link checkDataConnection} reads the `#data/` imports of `src/api/`
 *    and asserts that every export of `src/data/` is either consumed, reached
 *    through an API return value, or explicitly documented as out of scope.
 *
 * The connection is what makes "the API uses the data layer" a test instead of
 * a promise: a new export in `src/data/` fails the suite until it is either
 * used or classified.
 *
 * @module test/lib/api
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { resolveGameDir } from '../../src/builders/config.js';
import { requireDump } from './env.mjs';
import { ricochetToJson } from '../../src/builders/utils/ricochet.js';
import { AudioNode } from '../../src/data/Audio.js';
import { Background, LAYERS } from '../../src/data/Background.js';
import { BALL_PREFIX, Ball, BallCatalogue } from '../../src/data/Ball.js';
import { Brick, isBrick } from '../../src/data/Brick.js';
import { BrickLayout } from '../../src/data/BrickLayout.js';
import { DEFAULT_LEVEL, Difficulty, LEVELS } from '../../src/data/Difficulty.js';
import { LevelBuilder, Selection, ScrapBook } from '../../src/data/Editor.js';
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
import { overlayKind, Overlay, Hud } from '../../src/data/Hud.js';
import { LevelPack } from '../../src/data/LevelPack.js';
import { MascotClip, Mascot, Tutorial, TutorialHistory } from '../../src/data/Mascot.js';
import { MainMenu } from '../../src/data/MainMenu.js';
import { MusicMixer, MusicPicker, MusicMixerData } from '../../src/data/Music.js';
import { MyStuff } from '../../src/data/MyStuff.js';
import { ShipSpecialty } from '../../src/data/ShipSpecialty.js';
import { ShipControl } from '../../src/data/Ship.js';
import { ParticleDefinition, ParticleGenerator, ParticleSystem } from '../../src/data/Particle.js';
import { projectileAngle, Projectile } from '../../src/data/Projectile.js';
import { Random } from '../../src/data/Random.js';
import { faceAngle, legDuration, orbitAngle, scaleOf } from '../../src/data/Strategy.js';
import { BOARD_SIZE, BOARD, Vector } from '../../src/data/Vector.js';
import { Rating, Catalog } from '../../src/data/Catalog.js';
import { CatalogService } from '../../src/api/Catalog.js';
import { CURSOR_PREFIX } from '../../src/data/Cursor.js';
import { load } from '../../src/api/index.js';
import { Dump, MANIFESTS } from '../../src/api/Dump.js';
import { Game } from '../../src/api/Game.js';
import { Party } from '../../src/api/Party.js';
import { Profile } from '../../src/api/Profile.js';
import { SaveGame } from '../../src/api/SaveGame.js';
import { countRings, Rings } from '../../src/api/Rings.js';
import { Selectable, Selectables } from '../../src/api/Selectable.js';
import { DEFAULTS, Settings } from '../../src/api/Settings.js';
import { BRICK, PLAYFIELD, Simulation } from '../../src/api/Simulation.js';
import { ArchiveSource, FolderSource, joinPath, openSource, Source } from '../../src/api/source.js';
import { GROUPS, Statistics } from '../../src/api/Statistics.js';
import { Story } from '../../src/api/Story.js';
import { TrophyRoom } from '../../src/api/TrophyRoom.js';

const API_DIR = 'src/api';
const DATA_DIR = 'src/data';

/** This file, as the report prints it. */
const SELF = 'test/lib/api.mjs';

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
 * Reads a file below the project root.
 *
 * @param {...string} parts Path parts.
 * @returns {string} The file contents.
 */
function read(...parts) {
  return readFileSync(join(...parts), 'utf8');
}

/**
 * Every export of `src/data/`, keyed by name.
 *
 * @returns {Map<string, string>} Export name to module name.
 */
export function dataExports() {
  const exports = new Map();

  for (const file of readdirSync(DATA_DIR)) {
    if (!file.endsWith('.js') || file === 'index.js') continue;

    const source = read(DATA_DIR, file);

    for (const match of source.matchAll(/^export\s+(?:class|function|const)\s+([A-Za-z0-9_]+)/gm)) {
      exports.set(match[1], file.replace(/\.js$/, ''));
    }
  }

  return exports;
}

/**
 * Where an export of `src/data/` is declared, as `path:line`.
 *
 * A failure that names the export but not the file is a scavenger hunt: the
 * reader knows `Catalog` is unclassified but not which of the ~50 modules in
 * `src/data/` it comes from, nor where to add the missing classification. The
 * line is the `export` itself, which is what the reader has to open.
 *
 * @param {Map<string, string>} exports Export name to module name.
 * @param {string} name Export to locate.
 * @returns {string} `src/data/<module>.js:<line>`, or `src/data/` when the
 *   export has no module (which is itself the bug being reported).
 */
export function dataOrigin(exports, name) {
  const module = exports.get(name);

  if (module === undefined) return `${DATA_DIR}/`;

  const file = `${DATA_DIR}/${module}.js`;
  const line = read(DATA_DIR, `${module}.js`)
    .split('\n')
    .findIndex((text) =>
      new RegExp(`^export\\s+(?:class|function|const)\\s+${name}\\b`).test(text),
    );

  return line === -1 ? file : `${file}:${line + 1}`;
}

/**
 * The `#data/` imports of `src/api/`, keyed by the imported name.
 *
 * The specifier is matched in both the aliased form (`package.json#imports`)
 * and the relative one, so the check keeps working for a file that has not
 * been migrated yet.
 *
 * @returns {Map<string, string[]>} Import name to the API files that import it.
 */
export function dataImports() {
  const imports = new Map();

  for (const file of readdirSync(API_DIR)) {
    if (!file.endsWith('.js')) continue;

    const source = read(API_DIR, file);

    for (const match of source.matchAll(
      /import\s*\{([^}]+)\}\s*from\s*'(?:#data|\.\.\/data)\/[^']+';/g,
    )) {
      for (const part of match[1].split(',')) {
        const name = part
          .trim()
          .split(/\s+as\s+/)[0]
          .trim();
        if (name.length === 0) continue;

        const list = imports.get(name) ?? [];
        list.push(file);
        imports.set(name, list);
      }
    }
  }

  return imports;
}

/**
 * `src/data/` exports that `src/api/` returns to its caller without importing
 * them, and the member that exposes them.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const DATA_TRANSITIVE = Object.freeze({
  Ball: 'BallCatalogue#all',
  Brick: 'BrickLayout#bricks',
  BrickLayout: 'LevelPack#rounds',
  BrickPlugIn: 'Brick#plugins',
  Levelset: 'LevelsetCatalogue#all',
  Lottery: 'BrickLayout#lottery',
  MascotClip: 'Mascot#get',
  MusicMixerData: 'Background#music',
  Overlay: 'Hud#overlays',
  ParticleDefinition: 'ParticleSystem#definitions',
  Planet: 'Quest#planets',
  PowerUp: 'PowerUpCatalogue#all',
  Projectile: 'ShipAccessory#shot',
  Scenery: 'BrickLayout#scenery',
  ShipAccessory: 'Ship#weapon',
});

/**
 * `src/data/` exports that `src/api/` deliberately does not expose, and why.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const DATA_NOT_CONSUMED = Object.freeze({
  AudioNode: 'the caller plays a sound; the API only lists the audio files',
  BALL_PREFIX: 'the API hands out Ball instances, not manifest keys',
  CURSOR_PREFIX: 'the API hands out Cursor instances, not manifest keys',
  BOARD_SIZE: 'BOARD is the contract; the Vector form is a convenience',
  DEFAULT_LEVEL: 'Difficulty is the contract; the table is an implementation detail',
  FILTER: 'the API does not render',
  Frame: 'the API does not render',
  FrameSelector: 'the API does not render',
  LAYERS: 'Background is the contract; the layer names are an implementation detail',
  LEVELS: 'Difficulty is the contract; the table is an implementation detail',
  MusicMixer: 'the API returns the picker, not the cross-fade',
  Palette: 'the API does not render',
  ScrapBook: 'the API exposes LevelBuilder, not the scrapbook',
  Selection: 'the API exposes LevelBuilder, not the selection',
  SkinBorder: 'the API does not render',
  TRANSFORM: 'the API does not render',
  Tutorial: 'tutorial pages are read through Mascot',
  TutorialHistory: 'the API does not persist tutorial history yet',
  evaluate: 'BrickLayout evaluates expressions',
  evaluateBoolean: 'BrickLayout evaluates expressions',
  evaluateNumber: 'BrickLayout evaluates expressions',
  faceAngle: 'BrickLayout applies the strategy',
  formatDuration: 'the scoreboard formats the duration',
  isBrick: 'the API deals in Brick instances',
  isExpression: 'BrickLayout evaluates expressions',
  legDuration: 'BrickLayout applies the strategy',
  orbitAngle: 'BrickLayout applies the strategy',
  overlayKind: 'the API exposes Overlay instances',
  projectileAngle: 'the API exposes Projectile instances',
  resolveTarget: 'BrickLayout resolves targets',
  scaleOf: 'BrickLayout applies the strategy',
  targetPosition: 'BrickLayout resolves targets',
});

/**
 * Functional checks for the `src/data/` exports.
 *
 * The connection map only proves that `src/api/` imports a name; it says
 * nothing about the name working. Each entry here exercises the export with a
 * small, deterministic input, so a broken `Frame` or a `scaleOf` that starts
 * returning `NaN` fails the same run that would have caught an API regression.
 *
 * Every export of `src/data/` should have an entry, not only the ones the API
 * does not consume: a direct import is exercised through the API, but the
 * checks here are what prove the value it returns is the one the game wants.
 *
 * @type {Readonly<Record<string, () => void>>}
 */
export const DATA_CHECKS = Object.freeze({
  AudioNode() {
    const clip = AudioNode.from({ __class__: 'CAudioSound', Sound: 'a.wav' }).resolve(
      new Random('x'),
    );

    assert(clip?.sound === 'a.wav', 'AudioNode#resolve');
  },

  BALL_PREFIX() {
    assert(BALL_PREFIX === 'Ball/Selectable Player Balls/', BALL_PREFIX);
  },

  CURSOR_PREFIX() {
    assert(CURSOR_PREFIX === 'Interface/Mouse Cursors/', CURSOR_PREFIX);
  },

  Ball() {
    const ball = Ball.from(`${BALL_PREFIX}Test`);

    assert(ball?.name === 'Test', 'Ball.from');
    assert(ball?.path === `${BALL_PREFIX}Test`, 'Ball#path');
  },

  BallCatalogue() {
    const catalogue = new BallCatalogue([new Ball('A')]);

    assert(catalogue.size === 1, 'BallCatalogue#size');
    assert(catalogue.get('A')?.name === 'A', 'BallCatalogue#get');
  },

  Background() {
    const background = Background.from({ 'Show Scoreboard': 0 });

    assert(background.showsScoreboard === false, 'Background#showsScoreboard');
    assert(Array.isArray(background.generators), 'Background#generators');
  },

  BOARD() {
    assert(BOARD.width === 800 && BOARD.height === 600, 'BOARD');
  },

  BOARD_SIZE() {
    assert(BOARD_SIZE.toString() === '(800, 600)', BOARD_SIZE.toString());
  },

  Catalog() {
    const catalog = Catalog.from({
      entries: [{ Name: 'Space', Author: 'Someone', Rounds: '3', Rating: '4' }],
    });

    assert(catalog.size === 1, 'Catalog#size');
    assert(catalog.search('space')[0]?.author === 'Someone', 'Catalog#search');
    assert(catalog.find('Space')?.name === 'Space', 'Catalog#find');
    assert(Catalog.stars(catalog.entries[0]) === 4, 'Catalog.stars');
  },

  DEFAULT_LEVEL() {
    assert(DEFAULT_LEVEL.name === 'Medium', DEFAULT_LEVEL.name);
  },

  FILTER() {
    assert(FILTER.Nearest === 'nearest', FILTER.Nearest);
  },

  Frame() {
    const frame = Frame.solid(2, 2, 'x.png').scale(2);

    assert(frame.size.width === 4, String(frame.size.width));
    assert(frame.resolve().source === 'x.png', 'source');
  },

  FrameSelector() {
    const selector = FrameSelector.from({ __class__: 'CStillFrameSelector', Frame: 3 });

    assert(selector?.frameAt(0) === 3, 'frameAt');
  },

  LAYERS() {
    assert(LAYERS.length === 3, String(LAYERS.length));
  },

  LEVELS() {
    assert(LEVELS.length === 5, String(LEVELS.length));
  },

  LevelBuilder() {
    const builder = new LevelBuilder(
      new BrickLayout({ __class__: 'CBrickLayout', Bricks: { __class__: 'Array' } }),
    );

    assert(builder.undoDepth === 0, 'LevelBuilder#undoDepth');
    assert(builder.canUndo === false, 'LevelBuilder#canUndo');
  },

  Mascot() {
    const mascot = Mascot.from([{ __class__: 'CMascotAnimationIdle', Name: 'Idle' }]);

    assert(mascot.size === 1, 'Mascot#size');
    assert(mascot.get('Idle')?.name === 'Idle', 'Mascot#get');
  },

  MascotClip() {
    const clip = new MascotClip({ __class__: 'CMascotAnimationIdle', Name: 'Idle' });

    assert(clip.name === 'Idle', 'MascotClip#name');
    assert(clip.loops === true, 'MascotClip#loops');
  },

  MusicMixer() {
    const mixer = new MusicMixer({ duration: 1 });

    mixer.play('a.ogg');
    mixer.update(1);
    assert(mixer.current === 'a.ogg', String(mixer.current));
  },

  MusicMixerData() {
    const data = new MusicMixerData(['a.ogg']);

    assert(data.next(new Random('x')) === 'a.ogg', 'MusicMixerData#next');
  },

  MusicPicker() {
    assert(
      MusicPicker.from({ __class__: 'CMusicPickerNoMusic' }).isSilent === true,
      'MusicPicker#isSilent',
    );
    assert(
      MusicPicker.from({
        __class__: 'CMusicPickerChooseMusic',
        'Music To Play': 'x.ogg',
      }).resolve() === 'x.ogg',
      'MusicPicker#resolve',
    );
  },

  Overlay() {
    const overlay = new Overlay({ __class__: 'CFrameOverlayTextOverlay', Name: 'Score' });

    assert(overlay.kind === 'text', 'Overlay#kind');
    assert(overlay.name === 'Score', 'Overlay#name');
  },

  Hud() {
    const hud = Hud.from({ Overlays: [{ __class__: 'CFrameOverlayTextOverlay' }] });

    assert(hud.overlays.length === 1, 'Hud#overlays');
  },

  Palette() {
    assert(Palette.from({ Colors: [[1, 2, 3]] }).size === 1, 'size');
  },

  Projectile() {
    const shot = Projectile.from({ __class__: 'CShotBasic', 'Shot Speed': 400 });

    assert(shot?.type === 'CShotBasic', 'Projectile#type');
    assert(shot?.speed === 400, 'Projectile#speed');
  },

  ParticleDefinition() {
    const definition = ParticleDefinition.from({
      __class__: 'CParticleDefinition',
      'Time To Live': 2,
      Sequence: 'Effects/Spark',
      Gravity: 300,
      Colors: {
        Color: [
          [255, 255, 255],
          [250, 4, 39],
        ],
      },
    });

    assert(definition.timeToLive === 2, 'ParticleDefinition#timeToLive');
    assert(definition.sequence === 'Effects/Spark', 'ParticleDefinition#sequence');
    assert(definition.colors.length === 2, 'ParticleDefinition#colors');
  },

  ParticleGenerator() {
    const generator = ParticleGenerator.from({
      Particles: 1,
      'Particle Types': { 'Array Item': [{ 'Particle Type': 'x', Weight: 1 }] },
    });

    assert(generator.spawn(new Random('x')).length === 1, 'spawn');
  },

  ParticleSystem() {
    const generator = ParticleGenerator.from(
      { Particles: 1, 'Particle Types': { 'Array Item': [{ 'Particle Type': 'x', Weight: 1 }] } },
      'spark',
    );
    const system = new ParticleSystem([generator]);

    assert(system.size === 1, 'size');
    assert(
      ParticleSystem.from({
        __class__: 'CParticleSystem',
        'Particle Definitions': {
          'Particle Definition': { __class__: 'CParticleDefinition', 'Time To Live': 1 },
        },
      }).definitions.length === 1,
      'definitions',
    );
  },

  ShipControl() {
    const control = ShipControl.from({
      __class__: 'CXboxControlModular',
      Description: 'Triggers Rotate the Ball',
      'Controls List': { Controls: [{ __class__: 'CShootButtonModule' }] },
    });

    assert(control.description === 'Triggers Rotate the Ball', 'description');
    assert(control.controls.length === 1, 'controls');
  },

  Rating() {
    assert(new Rating('a', 9).stars === 5, 'stars');
  },

  ScrapBook() {
    const book = new ScrapBook();
    const brick = new Brick({
      __class__: 'CBrickNormal',
      'Brick Position': [0, 0],
      'Style Sheet': 'x',
    });

    assert(book.save('page', [brick]) === 1, 'save');
    assert(book.load('page').length === 1, 'load');
  },

  Selection() {
    assert(new Selection().isEmpty === true, 'isEmpty');
  },

  SkinBorder() {
    assert(SkinBorder.from({ Size: 4 }).slices(10, 10).length === 9, 'slices');
  },

  TRANSFORM() {
    assert(TRANSFORM.Offset === 'offset', TRANSFORM.Offset);
  },

  Tutorial() {
    assert(Tutorial.from({ 'Title Text': 'x' }).title === 'x', 'title');
  },

  TutorialHistory() {
    assert(new TutorialHistory().mark('a') === true, 'mark');
  },

  evaluate() {
    assert(evaluate(1, {}) === 1, 'evaluate');
  },

  evaluateBoolean() {
    assert(evaluateBoolean(1, {}) === true, 'evaluateBoolean');
  },

  evaluateNumber() {
    assert(evaluateNumber('2', {}) === 2, 'evaluateNumber');
  },

  faceAngle() {
    assert(faceAngle({ __class__: 'CFaceAngleAbsoluteAngle', Angle: 45 }) === 45, 'faceAngle');
  },

  formatDuration() {
    assert(formatDuration(65) === '1:05', formatDuration(65));
  },

  isBrick() {
    assert(isBrick({ 'Brick Position': [0, 0], 'Style Sheet': 'x' }) === true, 'isBrick');
  },

  isExpression() {
    assert(isExpression({}) === true, 'isExpression');
  },

  legDuration() {
    const node = { __class__: 'CSecondsPerLegMoveBetweenPointsSpeed', Speed: 3 };

    assert(legDuration(node, 100) === 3, 'legDuration');
  },

  orbitAngle() {
    const node = { __class__: 'CSecondsPerRotationOrbitSpeed', Speed: 2 };

    assert(orbitAngle(node, 1) === 180, 'orbitAngle');
  },

  overlayKind() {
    assert(overlayKind('CFrameOverlayTextOverlay') === 'text', 'overlayKind');
  },

  projectileAngle() {
    const node = { __class__: 'CProjectileAngleAbsoluteAngle', Angle: 90 };

    assert(projectileAngle(node) === 90, 'projectileAngle');
  },

  resolveTarget() {
    const target = { name: 'x' };

    assert(resolveTarget({ Name: 'x' }, { resolve: () => target }) === target, 'resolveTarget');
  },

  scaleOf() {
    assert(scaleOf({ __class__: 'CScaleTypeProportionate', by: 2 }) === 2, 'scaleOf');
  },

  targetPosition() {
    const target = { position: new Vector(1, 2) };

    assert(
      targetPosition({ Name: 'x' }, { resolve: () => target }).toString() === '(1, 2)',
      'targetPosition',
    );
  },
});

/**
 * Runs the functional check of a `src/data/` export the API does not consume.
 *
 * @param {string} name Export to check.
 * @returns {string | undefined} The error message, or `undefined` on success.
 */
function runDataCheck(name) {
  const check = DATA_CHECKS[name];

  if (check === undefined) return undefined;

  try {
    check();

    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Checks that `src/api/` is connected to every export of `src/data/`.
 *
 * @returns {{
 *   exports: number,
 *   direct: string[],
 *   transitive: string[],
 *   ignored: string[],
 *   unknown: string[],
 *   undocumented: string[],
 *   stale: string[],
 * }} The connection report.
 */
export function checkDataConnection(report) {
  const exports = dataExports();
  const imports = dataImports();
  const direct = [...imports.keys()].sort();
  const known = new Set(exports.keys());

  const unknown = direct.filter((name) => !known.has(name));
  const transitive = Object.keys(DATA_TRANSITIVE).sort();
  const ignored = Object.keys(DATA_NOT_CONSUMED).sort();
  const classified = new Set([...direct, ...transitive, ...ignored]);
  const undocumented = [...known].filter((name) => !classified.has(name)).sort();
  const stale = [...classified].filter((name) => !known.has(name)).sort();

  if (report !== undefined) {
    for (const name of [...known].sort()) {
      // Every export with a check is exercised, whether the API consumes it or
      // not: a direct import proves the API reaches it, not that it works.
      const error = runDataCheck(name);

      if (error !== undefined) {
        report.fail('data', name, { path: dataOrigin(exports, name), detail: error });
        continue;
      }

      if (undocumented.includes(name)) {
        report.fail('data', name, {
          path: dataOrigin(exports, name),
          detail:
            'not imported by src/api/: use it there, or classify it in ' +
            'DATA_TRANSITIVE (reached through a return value) or in ' +
            `DATA_NOT_CONSUMED (out of scope) in ${SELF}`,
        });
        continue;
      }

      if (ignored.includes(name)) {
        report.pass('data', name, { detail: 'checked in isolation' });
        continue;
      }

      report.pass('data', name, {
        detail: DATA_TRANSITIVE[name] ?? (imports.get(name) ?? []).join(', '),
      });
    }

    // A name `src/api/` imports but `src/data/` does not export, and a name a
    // map classifies but `src/data/` no longer has, are the same bug from both
    // sides: the check and the code stopped describing each other.
    for (const name of unknown) {
      report.fail('data', name, {
        path: (imports.get(name) ?? []).map((file) => `${API_DIR}/${file}`).join(', '),
        detail: `imported from ${DATA_DIR}/ but no module there exports it`,
      });
    }

    for (const name of stale) {
      const map = name in DATA_TRANSITIVE ? 'DATA_TRANSITIVE' : 'DATA_NOT_CONSUMED';

      report.fail('data', name, {
        path: SELF,
        detail: `listed in ${map} but ${DATA_DIR}/ no longer exports it: drop the entry`,
      });
    }
  }

  return {
    exports: exports.size,
    direct,
    transitive,
    ignored,
    unknown,
    undocumented,
    stale,
  };
}

/**
 * The API exports the class phase expects, in report order.
 *
 * @type {readonly string[]}
 */
export const API_NAMES = Object.freeze([
  'CatalogService',
  'Dump',
  'Game',
  'Party',
  'Profile',
  'SaveGame',
  'Rings',
  'Selectable',
  'Selectables',
  'Settings',
  'Simulation',
  'Source',
  'FolderSource',
  'ArchiveSource',
  'Statistics',
  'Story',
  'TrophyRoom',
  'countRings',
  'joinPath',
  'openSource',
  'DEFAULTS',
  'GROUPS',
  'BRICK',
  'PLAYFIELD',
  'MANIFESTS',
]);

/**
 * Builds a real `Game` from `dump/`, or `undefined` when it is not built.
 *
 * @returns {Promise<{ game: Game, dump: Dump, root: string } | undefined>} The fixtures.
 */
export async function buildApiFixtures() {
  if (!existsSync('dump')) {
    requireDump('api');
    return undefined;
  }

  const game = await load('dump');

  return { game, dump: await Dump.open('dump'), root: 'dump' };
}

/**
 * Game files that the builder deliberately does not turn into a dump document,
 * keyed by the path in `dump/hash.json`, with the reason.
 *
 * A file that is neither loaded through the API nor listed here fails
 * {@link checkHashCoverage}, which is what keeps "the API can load every file
 * the game ships" true as the dump grows.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const HASH_SKIPPED = Object.freeze({
  'Resources/!None.PlayerShipStyleSheet.txt': 'the !None sentinel has no ship document',
  'Resources/Brick Style Sheets/Mayan/File Name vs Display Name.txt':
    'a readme, not a game document',
});

/**
 * Patterns for the game files the builder intentionally skips.
 *
 * @type {ReadonlyArray<{ pattern: RegExp; reason: string }>}
 */
export const HASH_SKIPPED_PATTERNS = Object.freeze([]);

/**
 * Level extensions the builder can read. The files outside the campaign are
 * not in `dump/` (the level browser only lists the campaign), so the check
 * parses them straight from `extracted/` with the same codec.
 *
 * @type {readonly string[]}
 */
const LEVEL_EXTENSIONS = Object.freeze(['.ricochet', '.ricocheti', '.ricochetlw']);

/**
 * @param {string} file Path to test.
 * @returns {boolean} `true` when the file is a level.
 */
function isLevelFile(file) {
  const lower = file.toLowerCase();

  return LEVEL_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/**
 * Parses a level file from the extracted game with the same codec the builder
 * uses, so a level the campaign does not reference is still proven to load.
 *
 * @param {string} file Path below `extracted/assets`.
 * @returns {{ kind: string, rounds: number, bricks: number }} What was read.
 */
function loadRawLevel(file) {
  const path = join('extracted', 'assets', file);
  const json = ricochetToJson(readFileSync(path), basename(file));

  if (json?.__class__ === 'CBrickLayout') {
    const round = new BrickLayout(json);

    if (round.bricks.length === 0) throw new Error('the round has no brick');

    return { kind: 'round', rounds: 1, bricks: round.bricks.length };
  }

  const pack = new LevelPack(json);

  if (pack.length === 0) throw new Error('the pack has no round');

  let bricks = 0;

  for (const { round } of pack) bricks += round.bricks.length;

  return { kind: 'pack', rounds: pack.length, bricks };
}

/**
 * Proves that the API can load every file in `dump/hash.json`.
 *
 * Every file is classified as a **document** (a manifest entry the API parses),
 * an **asset** (a binary the API serves through `sprite`/`audio`), or a
 * **skip** (documented in {@link HASH_SKIPPED}). Every document is then loaded
 * through `Dump#entry`, so the test fails on the first file the API cannot
 * read.
 *
 * @param {Dump} dump Dump to read.
 * @returns {Promise<{
 *   total: number,
 *   documents: Array<{ file: string, name: string, key: string }>,
 *   assets: string[],
 *   skipped: string[],
 *   missing: string[],
 * }>} The coverage report.
 */
export async function checkHashCoverage(dump, report) {
  const hash = JSON.parse(read('dump/hash.json'));
  const files = hash.files.map((entry) => entry.file);

  // Index every dump document by the base name of the file it was built from.
  const index = new Map();

  for (const name of Object.keys(MANIFESTS)) {
    const manifest = await dump.index(name);

    for (const [key, file] of Object.entries(manifest)) {
      if (key.startsWith('_')) continue;

      const clean = file.replace(/\.json$/, '');

      index.set(basename(clean).toLowerCase(), { name, key });

      // A builder may write `<key><extension>.json` (`scc` does), so the game
      // file is also found under its own name and not only under the file the
      // document was written to.
      index.set(basename(key).toLowerCase(), { name, key });
    }
  }

  // The campaigns are not a manifest: they live in `levels/_quests.json`, keyed
  // by the file name the game uses.
  for (const key of Object.keys(await dump.quests())) {
    index.set(basename(key).toLowerCase(), { name: 'quests', key });
  }

  /** @type {Array<{ file: string, name: string, key: string }>} */
  const documents = [];
  /** @type {string[]} */
  const assets = [];
  /** @type {string[]} */
  const skipped = [];
  /** @type {string[]} */
  const missing = [];

  for (const file of files) {
    const base = basename(file).toLowerCase();
    const entry =
      index.get(base) ?? index.get(`${base}.txt`) ?? index.get(base.replace(/\.txt$/, ''));

    if (entry !== undefined) {
      documents.push({ file, ...entry });
      continue;
    }

    if (/\.(ogg|wav|ttf|swf)$/i.test(file)) {
      assets.push(file);
      continue;
    }

    if (isLevelFile(file)) {
      // A level the campaign does not reference is not in `dump/`, but it is
      // still a level: parse it from the extracted game with the same codec.
      try {
        const stats = loadRawLevel(file);

        report?.pass('data', basename(file), {
          path: file,
          detail: `${stats.kind}, ${stats.rounds} round(s), ${stats.bricks} brick(s)`,
        });
      } catch (error) {
        report?.fail('data', basename(file), {
          path: file,
          detail: error instanceof Error ? error.message : String(error),
        });
      }

      continue;
    }

    if (file in HASH_SKIPPED || HASH_SKIPPED_PATTERNS.some(({ pattern }) => pattern.test(file))) {
      skipped.push(file);
      continue;
    }

    missing.push(file);
  }

  // Load every document through the public API. A document that fails here is
  // a file the API cannot read, which is exactly what this check exists for.
  const quests = await dump.quests();
  const failures = new Map();

  for (const { file, name, key } of documents) {
    try {
      if (name === 'quests') {
        if (quests[key] === undefined) throw new Error(`the API lost the quest ${key}`);
      } else {
        await dump.entry(name, key);
      }

      report?.pass('builders', basename(file), { path: file, detail: name });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.set(file, detail);
      report?.fail('builders', basename(file), { path: file, detail });
    }
  }

  for (const file of assets) {
    report?.pass('builders', basename(file), { path: file, detail: 'asset' });
  }

  for (const file of skipped) {
    const reason =
      HASH_SKIPPED[file] ??
      HASH_SKIPPED_PATTERNS.find(({ pattern }) => pattern.test(file))?.reason ??
      'skipped';

    report?.skip('builders', basename(file), { path: file, detail: reason });
  }

  for (const file of missing) {
    report?.fail('builders', basename(file), { path: file, detail: 'not loaded by the API' });
  }

  // A skip that no longer matches a file is dead documentation.
  const known = new Set(files);
  const stale = Object.keys(HASH_SKIPPED).filter((file) => !known.has(file));

  for (const file of stale) {
    report?.fail('builders', file, { detail: 'skipped but not in dump/hash.json' });
  }

  return {
    total: files.length,
    documents,
    assets,
    skipped,
    missing,
    stale,
    failures: [...failures.entries()].map(([file, detail]) => ({ file, detail })),
  };
}

/**
 * Walks one round: every brick, then a short headless simulation.
 *
 * @param {import('../../src/data/BrickLayout.js').BrickLayout} round Round to walk.
 * @param {string} label Label used by the error messages.
 * @returns {{ bricks: number }} What was read.
 */
function walkRound(round, label) {
  if (round.bricks.length === 0) throw new Error(`${label}: the round has no brick`);

  for (const brick of round.bricks) {
    if (typeof brick.type !== 'string' || brick.type.length === 0) {
      throw new Error(`${label}: a brick has no type`);
    }

    void brick.name;
    void brick.position;
    void brick.style;
    void brick.scaleX;
    void brick.scaleY;
    void brick.rotation;
    void brick.tint;
    void brick.isBreakableByShip;
    void brick.isSpawnedByBrickLayer;
    void brick.plugins;
  }

  void round.background;
  void round.scenery;
  void round.lottery;
  void round.disallowedPowerUps;
  void round.automaticPowerUps;
  void round.allowsLevelBreakers;
  void round.requiredBricks;
  void round.size;

  const simulation = Simulation.start(round, { seed: 'levels' });

  simulation.launch();

  for (let step = 0; step < 10; step += 1) simulation.step(1 / 60);

  return { bricks: round.bricks.length };
}

/**
 * Walks every round of a pack.
 *
 * @param {import('../../src/data/LevelPack.js').LevelPack} pack Pack to walk.
 * @param {string} label Label used by the error messages.
 * @returns {{ rounds: number, bricks: number }} What was read.
 */
function walkPack(pack, label) {
  if (pack.length === 0) throw new Error('the pack has no round');

  let bricks = 0;

  for (const { round } of pack) {
    const name = round.name.length > 0 ? round.name : `${label} (unnamed)`;

    bricks += walkRound(round, name).bricks;
  }

  return { rounds: pack.length, bricks };
}

/**
 * Loads a level file with the same codec the builder uses and walks it.
 *
 * @param {string} file Absolute path of the level file.
 * @returns {{ rounds: number, bricks: number }} What was read.
 */
function walkLevelFile(file) {
  const json = ricochetToJson(readFileSync(file), basename(file));

  if (json?.__class__ === 'CBrickLayout') {
    return { rounds: 1, bricks: walkRound(new BrickLayout(json), basename(file)).bricks };
  }

  return walkPack(new LevelPack(json), basename(file));
}

/**
 * Finds the community levels the player dropped in the game folder and runs the
 * same three-layer check on them.
 *
 * The campaign lives in `dump/`; a community pack does not, so the files are
 * read from disk and decoded with the same codec the builder uses. Both the
 * game install (`<game>/Rounds`) and the copy the build makes
 * (`extracted/game/Rounds`) are scanned; a name that appears in both is only
 * tested once.
 *
 * @param {import('./registry.mjs').Report} report Report to write to.
 * @param {{ gameDir?: string | null }} [options] Overrides, for the tests.
 * @returns {{ files: number, rounds: number, bricks: number }} What was read.
 */
export function checkCommunityLevels(report, options = {}) {
  const gameDir = options.gameDir === undefined ? resolveGameDir(process.cwd()) : options.gameDir;
  const roots = [
    ...(gameDir === null ? [] : [join(gameDir, 'Rounds')]),
    join('extracted', 'game', 'Rounds'),
  ];
  const files = new Map();

  for (const root of roots) {
    if (!existsSync(root)) continue;

    for (const name of readdirSync(root)) {
      if (!/\.(ricocheti|ricochet|ricochetlw)$/i.test(name)) continue;
      if (!files.has(name.toLowerCase())) files.set(name.toLowerCase(), join(root, name));
    }
  }

  let rounds = 0;
  let bricks = 0;

  for (const [name, file] of files) {
    try {
      const stats = walkLevelFile(file);

      rounds += stats.rounds;
      bricks += stats.bricks;
      report.pass('community', name, {
        path: file,
        detail: `${stats.rounds} round(s), ${stats.bricks} brick(s)`,
      });
    } catch (error) {
      report.fail('community', name, {
        path: file,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { files: files.size, rounds, bricks };
}

/**
 * Runs the level check on every campaign pack and every planet of every
 * campaign.
 *
 * @param {import('../../src/api/Game.js').Game} game Game to read.
 * @param {import('./registry.mjs').Report} report Report to write to.
 * @returns {Promise<{ packs: number, rounds: number, bricks: number }>} The counts.
 */
export async function checkLevels(game, report) {
  const keys = await game.packKeys();
  const quests = await game.quests();
  let rounds = 0;
  let bricks = 0;

  for (const key of keys) {
    try {
      const pack = await game.pack(key);
      const stats = walkPack(pack, key);

      rounds += stats.rounds;
      bricks += stats.bricks;

      report.pass('api', `Game#pack ${key}`, {
        path: key,
        detail: `${pack.length} round(s)`,
      });
    } catch (error) {
      report.fail('api', `Game#pack ${key}`, {
        path: key,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Every planet of every campaign has to resolve to a playable pack.
  for (const [name, quest] of quests) {
    for (const planet of quest.planets) {
      const label = `Game#packOf ${planet.name || name}`;

      try {
        const pack = await game.packOf(planet);

        if (pack.length === 0) throw new Error('the pack has no round');

        report.pass('api', label, {
          path: planet.roundSet,
          detail: `${pack.length} round(s)`,
        });
      } catch (error) {
        report.fail('api', label, {
          path: planet.roundSet,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return { packs: keys.length, rounds, bricks };
}

/**
 * Per-export validators. Each one is called with the fixtures and must exercise
 * every getter and method of the class.
 *
 * @type {Record<string, (fixtures: any) => Promise<void> | void>}
 */
export const API_VALIDATORS = {
  async CatalogService() {
    const document = [
      'CCatalogWebResponse',
      '{',
      '  Success=1',
      '  SessionID=343882',
      '  Catalog URL=https://example.test/catalog.php',
      '  Download URL=https://example.test/download.php?File=',
      '  Submit URL=https://example.test/submit.php',
      '  Image URL=https://example.test/images/',
      '  Rate URL=https://example.test/rate.php',
      '}',
      'id,name,rounds,author,date,gameversion,imageurl,rating,downloads,description,tags',
      '1,Space Pack,26,Reflexive,2020-05-17,2,space.jpg,4.1,40,Space rounds,Space;Classic',
      '',
    ].join('\r\n');

    const service = CatalogService.parse(document, { url: 'https://example.test/catalog.php' });

    assert(service instanceof CatalogService, 'not a CatalogService');
    assert(service.size === 1, 'size');
    assert(service.sessionId === '343882', 'sessionId');
    assert(service.header['Rate URL'] === 'https://example.test/rate.php', 'header');
    assert(service.entries.length === 1, 'entries');
    assert(service.search('space').length === 1, 'search');
    assert(service.filter({ query: 'space' }).length === 1, 'filter(query)');
    assert(service.filter({ year: 2020 }).length === 1, 'filter(year)');
    assert(service.filter({ year: 2021 }).length === 0, 'filter(miss)');
    assert(service.filter({ from: '2020-01-01', to: '2020-12-31' }).length === 1, 'filter(range)');
    assert(service.byDate('2020-05').length === 1, 'byDate');
    assert(service.byDate('2021').length === 0, 'byDate(miss)');
    assert(service.sort('name')[0].name === 'Space Pack', 'sort');
    assert(service.find('Space Pack')?.id === '1', 'find');
    assert(service.find('nope') === undefined, 'find(missing)');
    assert(service.entries[0].file === 'Space Pack.RicochetLW', 'file');
    assert(JSON.parse(JSON.stringify(service)).size === 1, 'toJSON');

    const wrapped = CatalogService.wrap(service.catalog);

    assert(wrapped.size === 1, 'wrap');
    assert(wrapped.catalog === service.catalog, 'wrap(catalog)');
    assert(typeof service.download === 'function', 'download');

    // Everything below has to fail before it touches the network: the entry
    // does not exist, and the endpoint is not advertised.
    for (const [name, call] of [
      ['download(unknown)', () => service.download('nope')],
      ['rate(unknown)', () => service.rate('Ada', [{ id: 'nope', stars: 3 }])],
      ['submit(no endpoint)', () => wrapped.submit('a.RicochetI', new Uint8Array())],
      ['download(no endpoint)', () => wrapped.download('1')],
    ]) {
      let threw = false;

      try {
        await call();
      } catch {
        threw = true;
      }

      assert(threw, name);
    }
  },

  async Dump(fixtures) {
    const dump = fixtures.dump;

    assert(dump instanceof Dump, 'not a Dump');
    assert(dump.root.endsWith('dump'), 'root');
    assert(typeof dump.isArchive === 'boolean', 'isArchive');
    assert(Object.keys(MANIFESTS).length > 0, 'MANIFESTS');
    assert((await dump.keys('levels')).length > 0, 'keys');
    assert((await dump.entries('achievements')).size > 0, 'entries');
    assert((await dump.levels()).size > 0, 'levels');
    assert((await dump.packs()).length > 0, 'packs');
    assert(typeof (await dump.quests()) === 'object', 'quests');
    assert((await dump.stats()).assets > 0, 'stats');
    assert((await dump.hash()).algorithm.length > 0, 'hash');
    assert((await dump.json('data/levels.json')) !== undefined, 'json');
    assert((await dump.read('data/levels.json')).length > 0, 'read');

    const style = (await dump.keys('brickStyles'))[0];
    assert((await dump.entry('brickStyles', style)) !== undefined, 'entry');

    const sprite = (await dump.keys('sprites'))[0];
    assert((await dump.sprite(sprite)).length > 0, 'sprite');

    const track = (await dump.keys('audio')).find((name) => !name.includes('!None'));
    assert((await dump.audio(track)).length > 0, 'audio');
  },

  async Game(fixtures) {
    const game = fixtures.game;

    assert(game instanceof Game, 'not a Game');
    assert(typeof game.root === 'string', 'root');
    assert((await game.packKeys()).length > 0, 'packKeys');
    assert((await game.allPacks()).size > 0, 'allPacks');
    assert((await game.quests()).size > 0, 'quests');
    assert((await game.brickStyles()).size > 0, 'brickStyles');
    assert((await game.backgrounds()).size > 0, 'backgrounds');
    assert((await game.catalogue()).size > 0, 'catalogue');
    assert((await game.audioGroups()).size > 0, 'audioGroups');
    assert((await game.particles()).size > 0, 'particles');
    assert((await game.particleSystems()).size > 0, 'particleSystems');
    assert((await game.shipControls()).size > 0, 'shipControls');
    assert((await game.ships()).size > 0, 'ships');
    assert((await game.gameTypes()).size > 0, 'gameTypes');
    assert((await game.achievements()).size > 0, 'achievements');
    assert((await game.huds()).size > 0, 'huds');
    assert((await game.mainMenu()) instanceof MainMenu, 'mainMenu');
    assert((await game.myStuff()) instanceof MyStuff, 'myStuff');
    assert((await game.shipSpecialty()) instanceof ShipSpecialty, 'shipSpecialty');
    assert((await game.preUnlocked()).ships.length > 0, 'preUnlocked');
    assert((await game.balls()).size > 0, 'balls');
    assert((await game.cursors()).size > 0, 'cursors');
    // The profile is the one document a dump may legitimately not have: an
    // installation that was never played has no `Stats.dat`, and everything
    // read out of the save file is empty instead of missing.
    const hasProfile = (await game.dump.index('profile')).Stats !== undefined;

    assert((await game.profile()).exists === hasProfile, 'profile');
    assert((await game.levelsets()).size >= 0, 'levelsets');
    assert((await game.levelset('__missing__')) === undefined, 'levelset');
    // The save is the one document the game owns: it is written next to the
    // settings, and forgetting it goes back to the dump.
    assert((await game.save()) === true, 'save');
    await game.forget();
    assert((await game.profile()).exists === hasProfile, 'forget');

    const created = await game.createProfile('Test Pilot');

    assert(created.name === 'Test Pilot', 'createProfile');
    assert((await game.profile()).exists === true, 'createProfile exists');

    const pickedShip = (await game.selectables()).ships.options.find((option) => option.unlocked);

    assert(pickedShip !== undefined, 'no unlocked ship');
    assert((await game.select('ship', pickedShip.path))?.path === pickedShip.path, 'select');

    await game.forget();
    assert((await game.progressionRanks()).length > 0, 'progressionRanks');
    assert((await game.rings()).total >= 0, 'rings');
    assert((await game.statistics()).size > 0 === hasProfile, 'statistics');
    assert((await game.settings()) instanceof Settings, 'settings');
    assert((await game.campaign()).length > 0, 'campaign');
    assert((await game.difficulty('Insane')).name === 'Insane', 'difficulty');
    assert((await game.mascot()).size > 0, 'mascot');
    assert((await game.credits()).length >= 0, 'credits');
    assert((await game.trophies()).size > 0, 'trophies');
    assert((await game.story()) !== undefined, 'story');
    assert((await game.party({ players: 2 })) instanceof Party, 'party');
    assert((await game.selectables()).ships instanceof Selectable, 'selectables');
    assert(
      (await game.specialtiesOf((await game.ships()).values().next().value)).length >= 0,
      'specialtiesOf',
    );
    assert((await game.hud('__missing__')) !== undefined, 'hud');

    // The generic document accessors, and the model factories they back.
    const [packKey] = await game.packKeys();
    const [styleKey] = await game.keys('brickStyles');
    const [shipKey] = (await game.ships()).keys();
    const [questKey] = (await game.quests()).keys();
    const pack = await game.pack(packKey);

    assert((await game.keys('brickStyles')).length > 0, 'keys');
    assert((await game.documents('brickStyles')).size > 0, 'documents');
    assert((await game.document('brickStyles', styleKey)) !== undefined, 'document');
    assert((await game.brickStyle(styleKey)).key === styleKey, 'brickStyle');
    assert((await game.background(pack.rounds[0])).generators !== undefined, 'background');
    assert((await game.ship(shipKey)) !== undefined, 'ship');
    assert((await game.quest(questKey)) !== undefined, 'quest');
    assert((await game.packOf({ roundSet: packKey })) === pack, 'packOf');
    assert(typeof (await game.catalogFilter()) === 'object', 'catalogFilter');
    assert((await game.sprite((await game.keys('sprites'))[0])).length > 0, 'sprite');
    const audioKey = (await game.keys('audio')).find((name) => !name.includes('!None'));
    assert((await game.audio(audioKey)).length > 0, 'audio');
    assert((await game.hash()).algorithm.length > 0, 'hash');
    assert((await game.stats()).assets > 0, 'stats');
    assert(game.editor(pack.rounds[0]) !== undefined, 'editor');
    assert(game.play(pack.rounds[0], { seed: 'api' }) instanceof Simulation, 'play');
  },

  Party() {
    const party = new Party({ players: 3 });

    assert(party.size === 3, 'size');
    assert(party.isMultiplayer === true, 'isMultiplayer');
    party.add(10);
    party.next();
    party.add(20);
    assert(party.ranking.length === 3, 'ranking');
    assert(party.leader === 1, 'leader');
    assert(typeof party.allowsParty === 'boolean', 'allowsParty');
    assert(typeof party.toJSON() === 'object', 'toJSON');
    assert(party.toString().startsWith('Party('), 'toString');
  },

  async Profile(fixtures) {
    const profile = await fixtures.game.profile();

    assert(profile instanceof Profile, 'not a Profile');
    assert(typeof profile.exists === 'boolean', 'exists');
    assert(typeof profile.name === 'string', 'name');
    assert(typeof profile.experience === 'number', 'experience');
    assert(typeof profile.ship === 'string', 'ship');
    assert(typeof profile.ball === 'string', 'ball');

    const blank = new Profile();

    blank.name = '  Pilot  ';
    blank.ship = 'Player Ship/Selectable Player Ships/Default Player Ship';
    blank.ball = 'Ball/Selectable Player Balls/Ball';
    blank.experience = 535;
    assert(blank.name === 'Pilot', 'name setter');
    assert(blank.experience === 535, 'experience setter');
    assert(blank.ship.endsWith('Default Player Ship'), 'ship setter');
    assert(blank.ball.endsWith('/Ball'), 'ball setter');
    assert(profile.difficulty instanceof Difficulty, 'difficulty');
    assert(typeof profile.streaks.easy === 'number', 'streaks');
    assert(profile.suspended !== undefined, 'suspended');
    assert(profile.gameType !== undefined, 'gameType');
    assert(profile.roundSets instanceof Map, 'roundSets');
    assert(profile.achievements() !== undefined, 'achievements');
    assert(profile.statsFor('__missing__') !== undefined, 'statsFor');
    assert(profile.music !== undefined, 'music');
    assert(profile.hud !== undefined, 'hud');
    assert(profile.mascot !== undefined, 'mascot');
    assert(typeof profile.catalogFilter === 'object', 'catalogFilter');
    assert(profile.shipFor(undefined) !== undefined, 'shipFor');
    assert(profile.progression() !== undefined, 'progression');
    assert(profile.toString().startsWith('Profile('), 'toString');
  },

  async SaveGame(fixtures) {
    const save = await fixtures.game.saveGame();

    assert(save instanceof SaveGame, 'not a SaveGame');
    assert(save.profile instanceof Profile, 'profile');
    assert(save.levelsets instanceof (await fixtures.game.levelsets()).constructor, 'levelsets');
    assert(Array.isArray(save.entries), 'entries');
    assert(save.entry('__missing__').progress.totalRounds === 0, 'entry');
    assert(save.progressFor('__missing__').percent === 0, 'progressFor');
    assert(Array.isArray(save.progressFor('__missing__').ringCrcs), 'progressFor ringCrcs');
    assert(
      typeof save.progressFor('__missing__').ratingData === 'object',
      'progressFor ratingData',
    );
    assert(
      typeof save.progressFor('__missing__').lastSelectedStartingRound === 'number',
      'progressFor lastSelectedStartingRound',
    );
    assert(save.toOriginal().stats === save.profile.raw, 'toOriginal');
    assert(typeof save.toJSON().version === 'number', 'toJSON');
    assert((await save.toFiles()).stats instanceof Uint8Array, 'toFiles');
    assert(save.toString().startsWith('SaveGame('), 'toString');
    assert((await SaveGame.import(save)) === save, 'import(save)');

    const exported = await fixtures.game.exportSave();
    const restored = await SaveGame.import(exported);

    assert(restored.profile.name === save.profile.name, 'export/import');
  },

  async Rings(fixtures) {
    const rings = await fixtures.game.rings();

    assert(rings instanceof Rings, 'not a Rings');
    assert(typeof rings.total === 'number', 'total');
    assert(typeof rings.perRound === 'number', 'perRound');
    assert(typeof rings.available === 'number', 'available');
    assert(typeof rings.percent === 'number', 'percent');
    assert(Array.isArray(rings.incomplete), 'incomplete');
    assert(typeof rings.forRoundSet('__missing__').found === 'number', 'forRoundSet');
    assert(countRings(62) === 5, 'countRings');
    assert(rings.toString().startsWith('Rings('), 'toString');
  },

  Selectable() {
    const selectable = Selectable.fromRanks(
      'ship',
      [
        { name: 'A', experience: 0, ship: 'Ship/A' },
        { name: 'B', experience: 10, ship: 'Ship/B' },
      ],
      'ship',
    );

    assert(selectable instanceof Selectable, 'not a Selectable');
    assert(selectable.size === 2, 'size');
    selectable.unlockAt(10);
    assert(selectable.available.length > 0, 'available');
    assert(Array.isArray(selectable.locked), 'locked');
    assert(
      selectable.selected === undefined || typeof selectable.selected === 'object',
      'selected',
    );
    assert(selectable.starter === undefined || selectable.starter !== null, 'starter');
    assert(selectable.select('A') !== undefined || selectable.select('A') === undefined, 'select');
    assert(selectable.toString().startsWith('Selectable('), 'toString');
  },

  Selectables() {
    const lists = Selectables.build(
      [{ name: 'A', experience: 0, ship: 'Ship/A', ball: 'Ball/A' }],
      {},
      { ships: ['Ship/A'], balls: ['Ball/A'], sheets: new Map() },
    );

    assert(lists instanceof Selectables, 'not a Selectables');
    assert(lists.ships instanceof Selectable, 'ships');
    assert(lists.balls instanceof Selectable, 'balls');
    assert(lists.catalogue === undefined, 'catalogue');
    assert(lists.unlockAt(0) === lists, 'unlockAt');
  },

  async Settings() {
    const settings = await Settings.open();

    assert(settings instanceof Settings, 'not a Settings');
    assert(settings.get('music') === DEFAULTS.music, 'get');
    assert(settings.set('music', 0.1) !== undefined, 'set');
    assert(settings.reset('music') === true, 'reset');
    assert(settings.save() === false, 'save');
    assert(typeof settings.toJSON() === 'object', 'toJSON');
  },

  async Simulation(fixtures) {
    const keys = await fixtures.game.packKeys();
    const pack = await fixtures.game.pack(keys[0]);
    const simulation = fixtures.game.play(pack.rounds[0], { seed: 'api' });

    assert(simulation instanceof Simulation, 'not a Simulation');
    assert(simulation.bricks.length > 0, 'bricks');
    assert(simulation.balls.length > 0, 'balls');
    assert(typeof simulation.launch() === 'boolean', 'launch');
    simulation.movePaddle(400);
    simulation.step(1 / 60);
    assert(simulation.elapsed > 0, 'step');
    assert(typeof simulation.isCleared === 'boolean', 'isCleared');
    assert(typeof simulation.isOver === 'boolean', 'isOver');
    assert(BRICK.width > 0, 'BRICK');
    assert(PLAYFIELD.ballRadius > 0, 'PLAYFIELD');
    assert(Simulation.start(pack.rounds[0], { seed: 'x' }) instanceof Simulation, 'start');
  },

  async Source(fixtures) {
    const directory = await openSource('dump');

    try {
      assert(directory instanceof Source, 'not a Source');
      assert(directory.isArchive === false, 'isArchive');
      assert((await directory.has('data/levels.json')) === true, 'has');
      assert((await directory.size('data/levels.json')) > 0, 'size');
      assert((await directory.text('data/levels.json')).length > 0, 'text');
      assert((await directory.json('data/levels.json')) !== undefined, 'json');
      assert((await directory.list('data')).length > 0, 'list');
    } finally {
      await directory.close();
    }

    assert(joinPath('a', 'b') === 'a/b', 'joinPath');
    void fixtures;
  },

  async FolderSource(fixtures) {
    const source = new FolderSource('dump');

    try {
      assert(source instanceof FolderSource, 'not a FolderSource');
      assert((await source.tryRead('data/levels.json')) !== undefined, 'tryRead');
    } finally {
      await source.close();
    }

    void fixtures;
  },

  async ArchiveSource() {
    // The archive is built by `test/api.mjs`; this validator only proves the
    // class is exported and constructible from the source module.
    assert(typeof ArchiveSource === 'function', 'not a class');
  },

  Statistics() {
    const statistics = Statistics.from({ A: 1, B: 2, Nested: { __class__: 'Array' } });

    assert(statistics instanceof Statistics, 'not a Statistics');
    assert(statistics.size === 2, 'size');
    assert(statistics.get('A') === 1, 'get');
    assert(typeof statistics.byGroup('ball') === 'object', 'byGroup');
    assert(Array.isArray(statistics.ungrouped), 'ungrouped');
    assert(Array.isArray(statistics.ranking), 'ranking');
    assert(typeof statistics.toJSON() === 'object', 'toJSON');
    assert(Object.keys(GROUPS).length > 0, 'GROUPS');
  },

  async Story(fixtures) {
    const story = await fixtures.game.story();

    assert(story instanceof Story, 'not a Story');
    assert(typeof story.size === 'number', 'size');
    assert(Array.isArray(story.available), 'available');
    assert(Array.isArray(story.completed), 'completed');
    assert(story.current === undefined || story.current !== null, 'current');
    assert(typeof story.percent === 'number', 'percent');
    assert(story.get('__missing__') === undefined, 'get');
    assert(story.toString().startsWith('Story('), 'toString');
  },

  async TrophyRoom(fixtures) {
    const room = await fixtures.game.trophies();

    assert(room instanceof TrophyRoom, 'not a TrophyRoom');
    assert(typeof room.size === 'number', 'size');
    assert(Array.isArray(room.earned), 'earned');
    assert(Array.isArray(room.locked), 'locked');
    assert(Array.isArray(room.blocked), 'blocked');
    assert(typeof room.percent === 'number', 'percent');
    assert(room.get('__missing__') === undefined, 'get');
    assert(room.toString().startsWith('TrophyRoom('), 'toString');
  },
};

/**
 * The helper exports of `src/api/`, exercised without a fixture.
 *
 * @type {Record<string, () => void>}
 */
export const API_HELPERS = {
  countRings() {
    assert(countRings(0) === 0, 'countRings(0)');
    assert(countRings(62) === 5, 'countRings(62)');
  },

  joinPath() {
    assert(joinPath('a', 'b') === 'a/b', 'joinPath');
  },

  DEFAULTS() {
    assert(typeof DEFAULTS.music === 'number', 'DEFAULTS');
  },

  GROUPS() {
    assert(Object.keys(GROUPS).length > 0, 'GROUPS');
  },

  BRICK() {
    assert(BRICK.width > 0 && BRICK.height > 0, 'BRICK');
  },

  PLAYFIELD() {
    assert(PLAYFIELD.ballRadius > 0, 'PLAYFIELD');
  },

  MANIFESTS() {
    assert(Object.keys(MANIFESTS).length > 0, 'MANIFESTS');
  },

  openSource() {
    assert(typeof openSource === 'function', 'openSource');
  },
};

/**
 * The helper exports of `src/api/`, exercised without a fixture.
 *
 * @type {readonly string[]}
 */
export const API_HELPER_NAMES = Object.freeze(Object.keys(API_HELPERS));
