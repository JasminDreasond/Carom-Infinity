#!/usr/bin/env node
/**
 * Exercises the level model in `src/data/`.
 *
 * `src/types/` says what a level file looks like; `src/data/` is the same
 * object graph with behaviour, and this is what keeps the two honest. The
 * fixture is built in memory so the check runs without an installation; the
 * round-trip over the real game data is skipped when it is not there.
 *
 * @module test/game
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Achievement, AchievementHistory } from '../src/data/Achievement.js';
import { AudioNode } from '../src/data/Audio.js';
import { Background } from '../src/data/Background.js';
import { Brick, isBrick } from '../src/data/Brick.js';
import { BrickStyle } from '../src/data/BrickStyle.js';
import { DEFAULT_LEVEL, Difficulty, LEVELS } from '../src/data/Difficulty.js';
import { Planet, Quest } from '../src/data/Quest.js';
import { Catalog, Rating } from '../src/data/Catalog.js';
import { LevelBuilder, ScrapBook, Selection } from '../src/data/Editor.js';
import { Frame, Palette, SkinBorder } from '../src/data/Frame.js';
import { Hud, overlayKind } from '../src/data/Hud.js';
import { Mascot, Tutorial, TutorialHistory } from '../src/data/Mascot.js';
import { Events, GAME_EVENTS } from '../src/data/Events.js';
import { FrameSelector } from '../src/data/FrameSelector.js';
import { Lottery } from '../src/data/Lottery.js';
import { MusicMixer, MusicMixerData, MusicPicker } from '../src/data/Music.js';
import { ParticleGenerator, ParticleSystem } from '../src/data/Particle.js';
import { GameType, Progression, RoundStats, SuspendedGame } from '../src/data/Progression.js';
import { PowerUp, PowerUpCatalogue } from '../src/data/PowerUp.js';
import { Projectile, projectileAngle } from '../src/data/Projectile.js';
import { Random } from '../src/data/Random.js';
import { Scenery } from '../src/data/Scenery.js';
import { ScriptRuntime } from '../src/data/ScriptRuntime.js';
import { Simulation } from '../src/api/Simulation.js';
import { Ship, ShipAccessory } from '../src/data/Ship.js';
import { faceAngle, legDuration, orbitAngle, scaleOf } from '../src/data/Strategy.js';
import { BrickLayout } from '../src/data/BrickLayout.js';
import { LevelPack } from '../src/data/LevelPack.js';
import { Levelset, LevelsetCatalogue } from '../src/data/Levelset.js';
import { Profile } from '../src/api/Profile.js';
import { SaveGame } from '../src/api/SaveGame.js';
import {
  encodeLevelsets,
  levelsetsToJson,
  jsonToLevelsets,
} from '../src/builders/utils/levelsets.js';
import { BOARD, Vector } from '../src/data/Vector.js';
import { evaluate, evaluateNumber, formatDuration } from '../src/data/Expression.js';
import { coerceTree } from '../src/builders/utils/coerce.js';
import { parseReflexiveObjectText } from '../src/builders/utils/reflexive.js';
import { ricochetToJson } from '../src/builders/utils/ricochet.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

/** A round with two named bricks and one plug-in tree. */
function fixture() {
  return {
    __class__: 'CBrickLayout',
    'Display Name': 'Fixture',
    Author: 'Test',
    'Background Type': 'Environments/Test Chamber/Test Chamber',
    Bricks: {
      __class__: 'Array',
      'Item Count': 3,
      Brick: [
        {
          __class__: 'CBrickNormal',
          Name: 'Wall',
          'Brick Position': [100, 200],
          'Style Sheet': 'Test/Wall',
          'Scale X': 1,
          'Scale Y': 1,
          Rotate: 0,
          Tint: [255, 255, 255],
        },
        {
          __class__: 'CBrickPositionMarker',
          Name: 'Goal',
          'Brick Position': [400, 300],
          'Style Sheet': 'Test/Marker',
          'Scale X': 1,
          'Scale Y': 1,
          Rotate: 0,
          Tint: [255, 255, 255],
        },
        {
          __class__: 'CBrickCoin',
          Name: 'Coin',
          'Brick Position': [700, 500],
          'Style Sheet': 'Test/Coin',
          'Scale X': 1,
          'Scale Y': 1,
          Rotate: 0,
          Tint: [255, 0, 0],
          PlugIns: {
            __class__: 'CBrickPlugInSequence',
            Steps: {
              __class__: 'Array',
              'Item Count': 2,
              Step: [
                { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 2 },
                { __class__: 'CBrickPlugInDeleteSelf' },
              ],
            },
          },
        },
      ],
    },
  };
}

/**
 * Asserts the geometry helpers.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function vectorAssertions() {
  return [
    [
      'a vector round-trips through the file format',
      () => {
        const point = new Vector(12, 34);
        const [x, y] = point.toJSON();

        if (x !== 12 || y !== 34) throw new Error('toJSON');
        if (Vector.from([12, 34]).toString() !== '(12, 34)') throw new Error('from');
      },
    ],
    [
      'an invalid pair falls back to the origin',
      () => {
        if (Vector.from(undefined).toString() !== '(0, 0)') throw new Error('undefined');
        if (Vector.from(['a', 'b']).toString() !== '(0, 0)') throw new Error('strings');
        if (Vector.from([1, 2, 3]).toString() !== '(1, 2)') throw new Error('extra');
      },
    ],
    [
      'distance is euclidean',
      () => {
        const distance = new Vector(0, 0).distanceTo(new Vector(3, 4));
        if (distance !== 5) throw new Error(String(distance));
      },
    ],
    [
      'the board is 800x600',
      () => {
        if (BOARD.width !== 800 || BOARD.height !== 600) throw new Error('board');
      },
    ],
  ];
}

/**
 * Asserts the brick view.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function brickAssertions() {
  const layout = new BrickLayout(fixture());

  return [
    [
      'a brick exposes its geometry',
      () => {
        const wall = layout.find('Wall');

        if (wall === undefined) throw new Error('not found');
        if (wall.position.x !== 100 || wall.position.y !== 200) throw new Error('position');
        if (wall.style !== 'Test/Wall') throw new Error('style');
        if (wall.tint.join() !== '255,255,255') throw new Error('tint');
      },
    ],
    [
      'a brick can be moved without losing its type',
      () => {
        const brick = new Brick(fixture().Bricks.Brick[0]);
        brick.moveTo(new Vector(1, 2));

        if (brick.position.toString() !== '(1, 2)') throw new Error('moveTo');
        if (brick.type !== 'CBrickNormal') throw new Error('type');
      },
    ],
    [
      'a brick knows whether the layer places it',
      () => {
        const brick = new Brick({ __class__: 'CBrickNormal', 'Spawned by Brick Layer': 0 });
        if (brick.isSpawnedByBrickLayer) throw new Error('should be skipped');

        const placed = new Brick({ __class__: 'CBrickNormal' });
        if (!placed.isSpawnedByBrickLayer) throw new Error('should be placed');
      },
    ],
    [
      'isBrick tells a brick from a plug-in',
      () => {
        const coin = { __class__: 'CBrickCoin', 'Brick Position': [0, 0], 'Style Sheet': 'x' };

        if (!isBrick(coin)) throw new Error('coin');
        if (isBrick({ __class__: 'CBrickPlugInSequence' })) throw new Error('plugin');
        if (isBrick(null)) throw new Error('null');
      },
    ],
  ];
}

/**
 * Asserts the round view.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function layoutAssertions() {
  return [
    [
      'a round exposes its bricks and metadata',
      () => {
        const layout = new BrickLayout(fixture());

        if (layout.name !== 'Fixture') throw new Error('name');
        if (layout.background !== 'Environments/Test Chamber/Test Chamber') {
          throw new Error('background');
        }
        if (layout.bricks.length !== 3) throw new Error('bricks');
      },
    ],
    [
      'a brick can be found by name',
      () => {
        const layout = new BrickLayout(fixture());
        const goal = layout.find('Goal');

        if (goal === undefined) throw new Error('not found');
        if (goal.position.toString() !== '(400, 300)') throw new Error('position');
        if (layout.find('Nope') !== undefined) throw new Error('phantom');
      },
    ],
    [
      'the name index is dropped when a brick is removed',
      () => {
        const layout = new BrickLayout(fixture());
        const wall = layout.find('Wall');

        if (wall === undefined) throw new Error('not found');
        layout.removeBrick(wall);

        if (layout.find('Wall') !== undefined) throw new Error('stale index');
        if (layout.bricks.length !== 2) throw new Error('not removed');
      },
    ],
    [
      'a one-brick round has no Item Count',
      () => {
        const layout = new BrickLayout(fixture());

        while (layout.bricks.length > 1) {
          layout.removeBrick(layout.bricks[layout.bricks.length - 1]);
        }

        if (layout.raw.Bricks['Item Count'] !== undefined) throw new Error('Item Count written');
        if (Array.isArray(layout.raw.Bricks.Brick)) throw new Error('array written');
      },
    ],
    [
      'adding a brick keeps Item Count honest',
      () => {
        const layout = new BrickLayout(fixture());

        layout.addBrick({
          __class__: 'CBrickNormal',
          'Brick Position': [0, 0],
          'Style Sheet': 'x',
        });

        if (layout.raw.Bricks['Item Count'] !== 4) throw new Error('Item Count');
        if (layout.bricks.length !== 4) throw new Error('length');
      },
    ],
    [
      'a round can be queried by style and by type',
      () => {
        const layout = new BrickLayout(fixture());

        if (layout.bricksWithStyle('Test/Coin').length !== 1) throw new Error('style');
        if (layout.bricksOfType('CBrickCoin').length !== 1) throw new Error('type');
        if (layout.bricksNamed('Goal').length !== 1) throw new Error('name');
      },
    ],
    [
      'bricksInBox finds the bricks near a point',
      () => {
        const layout = new BrickLayout(fixture());
        const near = layout.bricksInBox(new Vector(100, 200), new Vector(10, 10));

        if (near.length !== 1) throw new Error(String(near.length));
      },
    ],
  ];
}

/**
 * Asserts the plug-in tree.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function pluginAssertions() {
  return [
    [
      'a plug-in tree is walked in file order',
      () => {
        const layout = new BrickLayout(fixture());
        const coin = layout.find('Coin');
        const steps = [...(coin?.plugins?.walk() ?? [])].map((node) => node.type);

        if (
          steps.join() !== 'CBrickPlugInSequence,CBrickPlugInWaitXSeconds,CBrickPlugInDeleteSelf'
        ) {
          throw new Error(steps.join());
        }
      },
    ],
    [
      'a wait node reports its delay',
      () => {
        const layout = new BrickLayout(fixture());
        const wait = [...(layout.find('Coin')?.plugins?.walk() ?? [])].find(
          (node) => node.type === 'CBrickPlugInWaitXSeconds',
        );

        if (wait?.waitSeconds !== 2) throw new Error(String(wait?.waitSeconds));
        if (wait.summary !== 'CBrickPlugInWaitXSeconds (2s)') throw new Error(wait.summary);
      },
    ],
    [
      'a brick without a tree has no plug-ins',
      () => {
        const layout = new BrickLayout(fixture());

        if (layout.find('Wall')?.plugins !== undefined) throw new Error('phantom tree');
      },
    ],
  ];
}

/**
 * Asserts the script runtime and the headless simulation.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function scriptAssertions() {
  return [
    [
      'a sequence waits, sets a variable and wakes on a message',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Switch',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInSequence',
                Steps: {
                  __class__: 'Array',
                  'Item Count': 3,
                  Step: [
                    { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 0.5 },
                    {
                      __class__: 'CBrickPlugInTriggerActionWhenHit',
                      Action: {
                        __class__: 'CSetLocalVariable',
                        'Variable Name': 'hit',
                        Value: 1,
                      },
                    },
                    { __class__: 'CBrickPlugInWaitForMessage', 'Message To Wait For': 'go' },
                  ],
                },
              },
            },
          },
        });
        const runtime = new ScriptRuntime(layout, { seed: 'script' });

        runtime.start();
        runtime.update(0.25);
        runtime.update(0.5);

        if (runtime.sendMessage('go') !== 1) throw new Error('message did not wake the script');

        runtime.clear();
      },
    ],
    [
      'a simultaneous block waits for every child',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Parallel',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInSequence',
                Steps: {
                  __class__: 'Array',
                  'Item Count': 2,
                  Step: [
                    {
                      __class__: 'CBrickPlugInSimultaneous',
                      'Simultaneous PlugIns': {
                        __class__: 'Array',
                        'Item Count': 2,
                        'Simultaneous PlugIn': [
                          { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 0.1 },
                          { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 0.2 },
                        ],
                      },
                    },
                    { __class__: 'CBrickPlugInWaitForMessage', 'Message To Wait For': 'after' },
                  ],
                },
              },
            },
          },
        });
        const runtime = new ScriptRuntime(layout, { seed: 'parallel' });

        runtime.start();
        runtime.update(0.15);

        if (runtime.sendMessage('after') !== 0) throw new Error('finished too early');

        runtime.update(0.1);

        if (runtime.sendMessage('after') !== 1) throw new Error('did not finish');
        runtime.clear();
      },
    ],
    [
      'a destroyed brick is worth its style score',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Score',
              'Brick Position': [400, 300],
              'Style Sheet': 'a',
              'Scale X': 1,
              'Scale Y': 1,
            },
          },
        });
        const simulation = Simulation.start(layout, {
          seed: 'score',
          brickStyles: new Map([['a', BrickStyle.from({ Score: 250 }, 'a')]]),
        });

        simulation.launch();

        const [ball] = simulation.balls;

        if (ball === undefined) throw new Error('no ball');
        ball.position = new Vector(400, 310);
        ball.velocity = new Vector(0, -380);
        simulation.step(1 / 60);

        if (simulation.score !== 250) throw new Error(String(simulation.score));
      },
    ],
    [
      'a create-bricks plug-in spawns its template',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Factory',
              'Brick Position': [100, 100],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInCreateBricks',
                'Number Of Bricks To Create': 1,
                'Create Brick Style': 'b',
                'Create Brick Details': {
                  __class__: 'CBrickNormal',
                  Name: 'Spawned',
                  'Brick Position': [0, 0],
                  'Style Sheet': 'a',
                },
              },
            },
          },
        });
        const simulation = Simulation.start(layout, { seed: 'spawn' });

        simulation.step(1 / 60);

        const spawned = layout.find('Spawned');

        if (spawned === undefined) throw new Error('brick was not spawned');
        if (spawned.position.toString() !== '(100, 100)')
          throw new Error(spawned.position.toString());
        if (spawned.style !== 'b') throw new Error(spawned.style);
      },
    ],
    [
      'the simulation drops and collects a power-up',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickPowerup',
              Name: 'Drop',
              'Brick Position': [400, 300],
              'Style Sheet': 'a',
              'Scale X': 1,
              'Scale Y': 1,
              'Forced Power-Ups': {
                __class__: 'Array',
                'Item Count': 1,
                'Forced Power-Up': 'Spark Ball',
              },
            },
          },
        });
        const simulation = Simulation.start(layout, {
          seed: 'drop',
          powerUps: catalogue(),
        });

        simulation.launch();

        const [ball] = simulation.balls;

        if (ball === undefined) throw new Error('no ball');
        ball.position = new Vector(400, 310);
        ball.velocity = new Vector(0, -380);
        simulation.step(1 / 60);

        if (simulation.bricks.length !== 0) throw new Error('brick was not destroyed');
        if (simulation.drops.join() !== 'Spark Ball') throw new Error(simulation.drops.join());
        if (simulation.collectPowerUp() !== 'Spark Ball') throw new Error('not collected');
        if (simulation.collectPowerUp() !== undefined) throw new Error('collected twice');
      },
    ],
  ];
}

/**
 * Asserts the gameplay/runtime updates added on top of the base model.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function updateAssertions() {
  /**
   * Builds a small simulation catalogue with the power-ups exercised below.
   *
   * @returns {PowerUpCatalogue} The catalogue.
   */
  const updateCatalogue = () =>
    PowerUpCatalogue.from(
      new Map([
        [
          'Fast.PowerUp',
          {
            __class__: 'CPowerUpFast',
            Name: 'Fast',
            'New Speed': 1.5,
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Slow.PowerUp',
          {
            __class__: 'CPowerUpSlow',
            Name: 'Slow',
            'New Speed': 0.5,
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Freeze.PowerUp',
          {
            __class__: 'CPowerUpFreeze',
            Name: 'Freeze',
            'Seconds To Freeze': 2.5,
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Split.PowerUp',
          {
            __class__: 'CPowerUpSplitBall',
            Name: 'Split',
            'New Ball Count': 3,
            'New Angle Range': 1,
            'New Position Range': 4,
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Bumper.PowerUp',
          {
            __class__: 'CPowerUpSaftyBumper',
            Name: 'Bumper',
            'Brick to Spawn': 'Special/Test Bumper',
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Spark.PowerUp',
          {
            __class__: 'CPowerUpAddPlugInToBall',
            Name: 'Spark',
            'Plug-In to add to balls': { __class__: 'CBallPlugInSpark' },
            'Occurrence Frequency Weighting': 1,
          },
        ],
        [
          'Blaster.PowerUp',
          {
            __class__: 'CPowerUpAddAccessoryToShip',
            Name: 'Blaster',
            'Ship Accessory': { __class__: 'CAccessoryGunLaser' },
            'Occurrence Frequency Weighting': 1,
          },
        ],
      ]),
    );

  /**
   * @returns {BrickLayout} An empty round for a simulation.
   */
  const emptyRound = () => new BrickLayout({ __class__: 'CBrickLayout' });

  return [
    [
      'a timed trigger blocks its sequence and respects its repeat limit',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Timed',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInSequence',
                Steps: {
                  __class__: 'Array',
                  Step: [
                    {
                      __class__: 'CBrickPlugInTriggerActionEveryXSeconds',
                      'Time To Wait': 1,
                      'Repeat Limit': 2,
                      Action: {
                        __class__: 'CSetLocalVariable',
                        'Variable Name': 'count',
                        Value: {
                          __class__: 'CExpressionAdd',
                          'Operand A': {
                            __class__: 'CExpressionLocalVariable',
                            'Variable Name': 'count',
                          },
                          'Operand B': 1,
                        },
                      },
                    },
                    { __class__: 'CSetLocalVariable', 'Variable Name': 'after', Value: 1 },
                  ],
                },
              },
            },
          },
        });
        const brick = layout.find('Timed');
        const runtime = new ScriptRuntime(layout, { seed: 'timer' });

        runtime.start();
        runtime.update(1.1);

        if (brick.variable('count') !== 1) throw new Error('first tick');
        if (brick.variable('after') !== 0) throw new Error('sequence was not blocked');

        runtime.update(1.1);

        if (brick.variable('count') !== 2) throw new Error('repeat limit');
        if (brick.variable('after') !== 1) throw new Error('sequence did not continue');
      },
    ],
    [
      'a destroyed brick can change its close neighbors',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: [
              {
                __class__: 'CBrickNormal',
                Name: 'Center',
                'Brick Position': [0, 0],
                'Style Sheet': 'from',
                PlugIns: {
                  __class__: 'CBrickPlugInChangeNeighborsWhenDestroyed',
                  'Change From Brick Style': 'from',
                  'Change To Brick Style': 'to',
                },
              },
              {
                __class__: 'CBrickNormal',
                Name: 'Near',
                'Brick Position': [10, 0],
                'Style Sheet': 'from',
              },
              {
                __class__: 'CBrickNormal',
                Name: 'Far',
                'Brick Position': [500, 500],
                'Style Sheet': 'from',
              },
            ],
          },
        });
        const runtime = new ScriptRuntime(layout, { seed: 'neighbors' });

        runtime.start();
        runtime.destroy(layout.find('Center'));

        if (layout.find('Near').style !== 'to') throw new Error('near brick was not changed');
        if (layout.find('Far').style !== 'from') throw new Error('far brick was changed');
      },
    ],
    [
      'a delayed style change waits for its updates',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Delayed',
              'Brick Position': [0, 0],
              'Style Sheet': 'before',
              PlugIns: {
                __class__: 'CBrickPlugInChangeSelfAfterDelay',
                'Updates Until Change': 6,
                'Change To Brick Style': 'after',
              },
            },
          },
        });
        const runtime = new ScriptRuntime(layout, { seed: 'delayed' });

        runtime.start();
        runtime.update(0.05);
        if (layout.find('Delayed').style !== 'before') throw new Error('changed too early');
        runtime.update(0.06);
        if (layout.find('Delayed').style !== 'after') throw new Error('did not change');
      },
    ],
    [
      'an every-time if restarts when its condition changes',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Switch',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInIf',
                Condition: {
                  __class__: 'CExpressionIfGreaterThan',
                  'Operand A': { __class__: 'CExpressionLocalVariable', 'Variable Name': 'cond' },
                  'Operand B': 0,
                },
                'Evaluate Condition': 'Every Time',
                'Restart When Condition Changes': 1,
                Then: { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 10 },
                Else: { __class__: 'CSetLocalVariable', 'Variable Name': 'else', Value: 1 },
              },
            },
          },
        });
        const brick = layout.find('Switch');
        const runtime = new ScriptRuntime(layout, { seed: 'if' });

        brick.setVariable('cond', 1);
        runtime.start();
        runtime.update(0.05);
        if (brick.variable('else') !== 0) throw new Error('else ran too early');

        brick.setVariable('cond', 0);
        runtime.update(0.1);
        if (brick.variable('else') !== 1) throw new Error('if did not restart');
      },
    ],
    [
      'a long update advances a movement script to its destination',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Mover',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInMoveToPoint',
                'End Point': { __class__: 'CScriptPositionAbsolutePoint', Position: [100, 0] },
                'Time To Complete': 1,
              },
            },
          },
        });
        const runtime = new ScriptRuntime(layout, { seed: 'move' });

        runtime.start();
        runtime.update(0.5);
        const middle = layout.find('Mover').position.x;
        if (!(middle > 0 && middle < 100)) throw new Error(`midpoint ${middle}`);
        runtime.update(0.6);
        if (layout.find('Mover').position.x !== 100) throw new Error('did not reach target');
      },
    ],
    [
      'this and thisBrick resolve the current brick in expressions',
      () => {
        const layout = new BrickLayout(fixture());
        const context = {
          level: layout,
          brick: layout.find('Wall'),
          resolve: (name) => layout.find(name),
        };

        if (
          evaluate({ __class__: 'CExpressionBrickXPosition', Brick: { Name: 'This' } }, context) !==
          100
        ) {
          throw new Error('This X');
        }
        if (
          evaluate(
            { __class__: 'CExpressionBrickYPosition', Brick: { Name: 'ThisBrick' } },
            context,
          ) !== 200
        ) {
          throw new Error('ThisBrick Y');
        }
        if (
          evaluate({ __class__: 'CExpressionBrickXPosition', Brick: { Name: 'Goal' } }, context) !==
          400
        ) {
          throw new Error('named target');
        }
      },
    ],
    [
      'button and recalling expressions read simulation state',
      () => {
        const layout = new BrickLayout(fixture());
        layout.fireButtonPressed = 1;
        layout.recallButtonPressed = 1;
        layout.playerIsRecalling = 1;
        const context = { level: layout };

        if (evaluate({ __class__: 'CExpressionFireButtonPressed' }, context) !== 1) {
          throw new Error('fire');
        }
        if (evaluate({ __class__: 'CExpressionRecallButtonPressed' }, context) !== 1) {
          throw new Error('recall');
        }
        if (evaluate({ __class__: 'CExpressionPlayerIsRecalling' }, context) !== 1) {
          throw new Error('recalling');
        }
      },
    ],
    [
      'invisible and off-screen filters affect style counts',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: [
              {
                __class__: 'CBrickNormal',
                Name: 'A',
                'Brick Position': [0, 0],
                'Style Sheet': 's',
              },
              {
                __class__: 'CBrickNormal',
                Name: 'B',
                'Brick Position': [10, 0],
                'Style Sheet': 's',
              },
            ],
          },
        });
        const context = { level: layout, brick: layout.find('A') };

        layout.setVisible(layout.find('B'), false);
        if (
          evaluate(
            {
              __class__: 'CExpressionNumberOfBricksOfStyle',
              'Brick Style': 's',
              'Include Invisible Bricks': 0,
            },
            context,
          ) !== 1
        ) {
          throw new Error('hidden filter');
        }
        if (
          evaluate(
            {
              __class__: 'CExpressionNumberOfBricksOfStyle',
              'Brick Style': 's',
              'Include Invisible Bricks': 1,
            },
            context,
          ) !== 2
        ) {
          throw new Error('include hidden');
        }
      },
    ],
    [
      'power-up documents expose their real gameplay fields',
      () => {
        const powerUp = new PowerUp(
          {
            __class__: 'CPowerUpFast',
            Name: 'Fast',
            'New Speed': 1.35,
            'Seconds To Freeze': 2.5,
            'New Ball Count': 3,
            'New Angle Range': 1.5,
            'New Position Range': 20,
            'Brick to Spawn': 'Special/Bumper',
          },
          'Fast',
        );

        if (powerUp.speed !== 1.35) throw new Error('speed');
        if (powerUp.freezeSeconds !== 2.5) throw new Error('freeze');
        if (powerUp.ballCount !== 3) throw new Error('ball count');
        if (powerUp.angleRange !== 1.5) throw new Error('angle');
        if (powerUp.positionRange !== 20) throw new Error('position');
        if (powerUp.brickToSpawn !== 'Special/Bumper') throw new Error('spawn');
        if (new PowerUp({}, 'Empty').speed !== undefined) throw new Error('empty');
      },
    ],
    [
      'escalating scale, orbit and leg helpers follow the data',
      () => {
        if (
          scaleOf(
            { __class__: 'CEscalatingScale', 'First Scale': 1, 'Last Scale': 3 },
            { index: 1, count: 3 },
          ) !== 2
        ) {
          throw new Error('scale');
        }
        if (orbitAngle({ __class__: 'CSecondsPerRotationOrbitSpeed', Speed: 2 }, 1) !== 180) {
          throw new Error('orbit');
        }
        if (
          legDuration({ __class__: 'CPixelsPerSecondMoveBetweenPointsSpeed', speed: 10 }, 100) !==
          10
        ) {
          throw new Error('leg');
        }
        if (
          Math.round(
            faceAngle(
              { __class__: 'CFaceAngleTowardsPosition', Position: [100, 0] },
              { origin: { x: 0, y: 0 } },
            ),
          ) !== 90
        ) {
          throw new Error('face');
        }
      },
    ],
    [
      'brick layout treats the board edge as off-screen',
      () => {
        const layout = emptyRound();
        const brick = new Brick({
          __class__: 'CBrickNormal',
          'Brick Position': [800, 0],
          'Style Sheet': 'a',
        });

        if (!layout.isOffScreen(brick)) throw new Error('right edge');
        brick.moveTo(new Vector(799, 0));
        if (layout.isOffScreen(brick)) throw new Error('inside');
      },
    ],
    [
      'simulation applies power-ups and exposes its event bus',
      () => {
        const simulation = Simulation.start(emptyRound(), {
          seed: 'powerups',
          powerUps: updateCatalogue(),
        });
        const events = [];
        const off = simulation.on('custom', (value) => events.push(value));

        simulation.emit('custom', 1);
        off();
        simulation.emit('custom', 2);

        if (events.join() !== '1') throw new Error('event bus');

        simulation.launch();
        const speed = simulation.ballSpeed;
        simulation.drops.push('Fast');
        simulation.collectPowerUp();
        if (simulation.ballSpeed <= speed) throw new Error('fast');

        simulation.drops.push('Split');
        simulation.collectPowerUp();
        if (simulation.balls.length !== 3) throw new Error('split');

        simulation.drops.push('Freeze');
        simulation.collectPowerUp();
        if (simulation.freeze !== 2.5) throw new Error('freeze');

        simulation.drops.push('Bumper');
        simulation.collectPowerUp();
        if (!simulation.spawned.includes('Special/Test Bumper')) throw new Error('bumper');

        simulation.drops.push('Spark');
        simulation.collectPowerUp();
        if (simulation.ballPlugin?.__class__ !== 'CBallPlugInSpark') throw new Error('plugin');

        simulation.drops.push('Blaster');
        simulation.collectPowerUp();
        if (simulation.weapon?.__class__ !== 'CAccessoryGunLaser') throw new Error('weapon');
      },
    ],
    [
      'simulation fires projectiles in the configured direction',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'Gun',
              'Brick Position': [100, 100],
              'Style Sheet': 'a',
              PlugIns: {
                __class__: 'CBrickPlugInFireProjectile',
                'Number Of Projectiles To Fire': 1,
                'Shot Speed': 100,
                Direction: { __class__: 'CProjectileAngleAbsoluteAngle', Angle: 0 },
              },
            },
          },
        });
        const simulation = Simulation.start(layout, { seed: 'projectile' });

        if (simulation.projectiles.length !== 1) throw new Error('projectile count');
        if (Math.abs(simulation.projectiles[0].velocity.x - 100) > 1e-6) {
          throw new Error('projectile x');
        }
        if (Math.abs(simulation.projectiles[0].velocity.y) > 1e-6) {
          throw new Error('projectile y');
        }
      },
    ],
    [
      'simulation handles change-area, factory, trapped-ball and shredder bricks',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: [
              {
                __class__: 'CBrickChangeArea',
                Name: 'Area',
                'Brick Position': [100, 100],
                'Style Sheet': 'Common/Change Area Large',
                'Change To Brick Style': 'changed',
              },
              {
                __class__: 'CBrickNormal',
                Name: 'Near',
                'Brick Position': [110, 100],
                'Style Sheet': 'from',
              },
              {
                __class__: 'CBrickFactory',
                Name: 'Factory',
                'Brick Position': [300, 100],
                'Style Sheet': 'a',
                'Number of bricks to generate': 1,
                'Generate Brick Style': 'spawned',
                'Generate Brick Details': {
                  __class__: 'CBrickNormal',
                  Name: 'Spawned',
                  'Brick Position': [0, 0],
                  'Style Sheet': 'a',
                },
              },
              {
                __class__: 'CBrickTrappedBall',
                Name: 'Trapped',
                'Brick Position': [500, 100],
                'Style Sheet': 'a',
                'Starting Angle': 90,
                'Starting Speed': 50,
              },
              {
                __class__: 'CBrickShredder',
                Name: 'Shredder',
                'Brick Position': [200, 200],
                'Style Sheet': 'a',
              },
            ],
          },
        });
        const simulation = Simulation.start(layout, { seed: 'bricks' });

        simulation.script.destroy(layout.find('Area'));
        if (layout.find('Near').style !== 'changed') throw new Error('change area');

        simulation.script.hit(layout.find('Factory'));
        if (layout.find('Spawned') === undefined) throw new Error('factory');

        simulation.script.hit(layout.find('Trapped'));
        if (simulation.balls.length !== 2) throw new Error('trapped ball');

        simulation.launch();
        const ball = simulation.balls[0];
        const ballsBeforeShredder = simulation.balls.length;
        ball.position = new Vector(200, 210);
        ball.velocity = new Vector(0, -380);
        simulation.step(1 / 60);
        if (simulation.balls.length !== ballsBeforeShredder - 1) throw new Error('shredder');
      },
    ],
  ];
}

/**
 * Asserts the gameplay mechanics that the level editor relies on.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function completenessAssertions() {
  /**
   * @param {LevelBrick[]} bricks Bricks of the round.
   * @returns {BrickLayout} The round.
   */
  const round = (bricks) =>
    new BrickLayout({
      __class__: 'CBrickLayout',
      Bricks: { __class__: 'Array', 'Item Count': bricks.length, Brick: bricks },
    });

  return [
    [
      'a sequence can be advanced by another brick',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Sequence',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInSequence',
              Steps: {
                __class__: 'Array',
                Step: [
                  { __class__: 'CBrickPlugInWaitXSeconds', 'Time To Wait': 10 },
                  { __class__: 'CSetLocalVariable', 'Variable Name': 'done', Value: 1 },
                ],
              },
            },
          },
          {
            __class__: 'CBrickNormal',
            Name: 'Trigger',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInTriggerActionWhenHit',
              Action: {
                __class__: 'CAdvanceToNextItemInSequence',
                'Brick With Sequence': { __class__: 'CScriptReferenceToTarget', Name: 'Sequence' },
              },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'advance' });

        runtime.start();
        runtime.update(0.1);
        if (layout.find('Sequence').variable('done') !== 0) throw new Error('advanced too early');

        runtime.hit(layout.find('Trigger'));
        if (layout.find('Sequence').variable('done') !== 1) throw new Error('did not advance');
      },
    ],
    [
      'a message sent to a brick does not wake another brick',
      () => {
        const waiter = (name) => ({
          __class__: 'CBrickNormal',
          Name: name,
          'Brick Position': [0, 0],
          'Style Sheet': 'a',
          PlugIns: {
            __class__: 'CBrickPlugInSequence',
            Steps: {
              __class__: 'Array',
              Step: [
                { __class__: 'CBrickPlugInWaitForMessage', 'Message To Wait For': 'go' },
                { __class__: 'CSetLocalVariable', 'Variable Name': 'heard', Value: 1 },
              ],
            },
          },
        });
        const layout = round([
          waiter('A'),
          waiter('B'),
          {
            __class__: 'CBrickNormal',
            Name: 'Sender',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInTriggerActionWhenHit',
              Action: {
                __class__: 'CActionSendMessage',
                Message: 'go',
                'Brick To Send To': { __class__: 'CScriptReferenceToTarget', Name: 'A' },
              },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'message' });

        runtime.start();
        runtime.hit(layout.find('Sender'));

        if (layout.find('A').variable('heard') !== 1) throw new Error('target did not wake');
        if (layout.find('B').variable('heard') !== 0) throw new Error('another brick woke up');
      },
    ],
    [
      'destroy self refuses to remove indestructible bricks',
      () => {
        const layout = round([
          {
            __class__: 'CBrickBallDeflector',
            Name: 'Deflector',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: { __class__: 'CBrickPlugInDestroySelf' },
          },
          {
            __class__: 'CBrickTeleporter',
            Name: 'Teleporter',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: { __class__: 'CBrickPlugInDestroySelf' },
          },
          {
            __class__: 'CBrickNormal',
            Name: 'Normal',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: { __class__: 'CBrickPlugInDestroySelf' },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'destroy' });

        runtime.start();

        if (layout.isDestroyed(layout.find('Deflector')))
          throw new Error('deflector was destroyed');
        if (layout.isDestroyed(layout.find('Teleporter'))) {
          throw new Error('teleporter was destroyed');
        }
        if (!layout.isDestroyed(layout.find('Normal'))) throw new Error('normal brick survived');
      },
    ],
    [
      'an instant power-up is applied on contact and respects its uses',
      () => {
        const layout = round([
          {
            __class__: 'CBrickInstantPowerUp',
            Name: 'Instant',
            'Brick Position': [400, 300],
            'Style Sheet': 'a',
            'Scale X': 1,
            'Scale Y': 1,
            'Maximum Uses': 2,
            'Power-Up': 'Fast',
          },
        ]);
        const simulation = Simulation.start(layout, { seed: 'instant' });
        const seen = [];

        simulation.on('powerup', (event) => seen.push(event.name));
        simulation.launch();

        for (let hit = 1; hit <= 2; hit += 1) {
          const ball = simulation.balls[0];

          simulation.elapsed += 0.2;
          ball.position = new Vector(400, 305);
          ball.velocity = new Vector(0, -300);
          simulation.step(1 / 60);

          if (seen.length !== hit) throw new Error(`use ${hit} was not applied`);
          if (hit === 1 && simulation.bricks.length !== 1) throw new Error('destroyed too early');
          if (hit === 2 && simulation.bricks.length !== 0) throw new Error('not destroyed');
        }
      },
    ],
    [
      'collecting a coin updates the rings-collected expression',
      () => {
        const layout = round([
          {
            __class__: 'CBrickCoin',
            Name: 'Coin',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
          },
        ]);
        const simulation = Simulation.start(layout, { seed: 'coin' });

        simulation.script.destroy(layout.find('Coin'));

        if (layout.rings !== 1) throw new Error(String(layout.rings));
        if (layout.evaluate({ __class__: 'CExpressionRingsCollectedOnThisLevel' }) !== 1) {
          throw new Error('expression');
        }
      },
    ],
    [
      'an exploding brick waits for its style explosion delay',
      () => {
        const layout = round([
          {
            __class__: 'CBrickExploder',
            Name: 'Boom',
            'Brick Position': [100, 100],
            'Style Sheet': 'Test/Delayed Exploder',
          },
          {
            __class__: 'CBrickNormal',
            Name: 'Neighbor',
            'Brick Position': [120, 100],
            'Style Sheet': 'a',
          },
        ]);
        const styles = new Map([
          [
            'Test/Delayed Exploder',
            BrickStyle.from(
              { 'Explosion X Radius': 80, 'Explosion Y Radius': 80, 'Explosion Delay': 0.5 },
              'Test/Delayed Exploder',
            ),
          ],
        ]);
        const simulation = Simulation.start(layout, { seed: 'explode', brickStyles: styles });

        simulation.script.destroy(layout.find('Boom'));
        if (layout.isDestroyed(layout.find('Neighbor'))) throw new Error('exploded immediately');

        simulation.step(0.25);
        if (layout.isDestroyed(layout.find('Neighbor'))) throw new Error('exploded too early');

        simulation.step(0.3);
        if (!layout.isDestroyed(layout.find('Neighbor'))) throw new Error('did not explode');
      },
    ],
    [
      'special bricks emit their gameplay events on destruction',
      () => {
        const layout = round([
          {
            __class__: 'CBrickFloatingBall',
            Name: 'Ball',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
          },
          {
            __class__: 'CBrickStarfishGoal',
            Name: 'Goal',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
          },
          {
            __class__: 'CBrickPoisonousSpaceship',
            Name: 'Ship',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            'Power Up To Drop': 'Fast',
          },
        ]);
        const simulation = Simulation.start(layout, { seed: 'special' });
        const events = [];

        for (const name of ['floating-ball', 'starfish-goal', 'spaceship', 'powerup-drop']) {
          simulation.on(name, () => events.push(name));
        }

        simulation.script.destroy(layout.find('Ball'));
        simulation.script.destroy(layout.find('Goal'));
        simulation.script.destroy(layout.find('Ship'));

        if (!events.includes('floating-ball')) throw new Error('floating-ball');
        if (!events.includes('starfish-goal')) throw new Error('starfish-goal');
        if (!events.includes('spaceship')) throw new Error('spaceship');
        if (!simulation.drops.includes('Fast')) throw new Error('drop');
      },
    ],
    [
      'wait nodes expose their countdown display',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Wait',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInWaitXSeconds',
              'Time To Wait': 1,
              'Countdown Display': { __class__: 'CPrintPlugInNone' },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'wait' });

        runtime.start();
        const script = runtime.scripts.find((candidate) => candidate.wait.type === 'wait');

        if (script?.wait.display?.__class__ !== 'CPrintPlugInNone') {
          throw new Error('missing countdown display');
        }
      },
    ],
    [
      'sound actions default volume and pitch to 100',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Sound',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'sound' });
        let played;

        runtime.events.on('sound', (event) => (played = event));
        runtime.runAction({ __class__: 'CActionPlaySound', Sound: 'Test' }, layout.find('Sound'));

        if (played?.volume !== 100 || played?.pitch !== 100)
          throw new Error(JSON.stringify(played));
      },
    ],
    [
      'a multi-hit side marked indestructible survives that side',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNHitSide',
            Name: 'Wall',
            'Brick Position': [100, 100],
            'Style Sheet': 'Test/Unbreakable Bottom',
            'Scale X': 1,
            'Scale Y': 1,
          },
        ]);
        const styles = new Map([
          [
            'Test/Unbreakable Bottom',
            BrickStyle.from(
              { Top: 'Normal Edge', Bottom: 'Nearly Indestructible Edge' },
              'Test/Unbreakable Bottom',
            ),
          ],
        ]);
        const simulation = Simulation.start(layout, { seed: 'side', brickStyles: styles });
        const ball = simulation.balls[0];

        simulation.launch();
        ball.position = new Vector(100, 112);
        ball.velocity = new Vector(0, -300);
        simulation.step(1 / 60);
        if (layout.isDestroyed(layout.find('Wall'))) throw new Error('bottom was destroyed');

        simulation.elapsed += 0.1;
        ball.position = new Vector(100, 88);
        ball.velocity = new Vector(0, 300);
        simulation.step(1 / 60);
        if (!layout.isDestroyed(layout.find('Wall'))) throw new Error('top survived');
      },
    ],
    [
      'teleporters match their partner by teleporter group',
      () => {
        const layout = round([
          {
            __class__: 'CBrickTeleporter',
            Name: 'In',
            'Brick Position': [100, 100],
            'Style Sheet': 'Test/Portal One',
          },
          {
            __class__: 'CBrickTeleporter',
            Name: 'Out',
            'Brick Position': [300, 100],
            'Style Sheet': 'Test/Portal Two',
          },
        ]);
        const styles = new Map([
          [
            'Test/Portal One',
            BrickStyle.from({ Type: 'Entrance', 'Teleporter Group Name': 'A' }, 'Test/Portal One'),
          ],
          [
            'Test/Portal Two',
            BrickStyle.from({ Type: 'Exit', 'Teleporter Group Name': 'A' }, 'Test/Portal Two'),
          ],
        ]);
        const simulation = Simulation.start(layout, { seed: 'portal', brickStyles: styles });
        const ball = simulation.balls[0];

        simulation.launch();
        ball.position = new Vector(100, 100);
        ball.velocity = new Vector(0, 0);
        simulation.step(1 / 60);

        if (ball.position.x !== 300 || ball.position.y !== 100) {
          throw new Error(ball.position.toString());
        }
      },
    ],
    [
      'a split brick spawns its children',
      () => {
        const layout = round([
          {
            __class__: 'CBrickSplitN',
            Name: 'Parent',
            'Brick Position': [100, 100],
            'Style Sheet': 'a',
            'Child to Spawn': [
              {
                __class__: 'CBrickNormal',
                Name: 'Child',
                'Brick Position': [120, 100],
                'Style Sheet': 'a',
              },
            ],
          },
        ]);
        const simulation = Simulation.start(layout, { seed: 'split' });

        simulation.script.destroy(layout.find('Parent'));

        if (layout.find('Child') === undefined) throw new Error('child was not spawned');
        if (!simulation.bricks.some((live) => live.brick.name === 'Child')) {
          throw new Error('child is not live');
        }
      },
    ],
    [
      'a state machine waits for its messages',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Machine',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInStateMachine',
              States: {
                __class__: 'Array',
                State: [
                  {
                    __class__: 'CState',
                    'Message To Wait For': 'go',
                    Sequence: {
                      __class__: 'CBrickPlugInSequence',
                      Steps: {
                        __class__: 'Array',
                        Step: {
                          __class__: 'CBrickPlugInSpawnFloatingText',
                          Message: { __class__: 'CExpressionDisplayableText', Text: 'go' },
                        },
                      },
                    },
                  },
                  {
                    __class__: 'CState',
                    'Message To Wait For': 'stop',
                    Sequence: {
                      __class__: 'CBrickPlugInSequence',
                      Steps: {
                        __class__: 'Array',
                        Step: {
                          __class__: 'CBrickPlugInSpawnFloatingText',
                          Message: { __class__: 'CExpressionDisplayableText', Text: 'stop' },
                        },
                      },
                    },
                  },
                ],
              },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'machine' });
        const seen = [];

        runtime.events.on('floating-text', (event) => seen.push(event.message));
        runtime.start();
        runtime.sendMessage('go');
        runtime.sendMessage('stop');

        if (!seen.includes('go')) throw new Error('go');
        if (!seen.includes('stop')) throw new Error('stop');
      },
    ],
    [
      'waiting for multiple hits counts down and wakes the sequence',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Hits',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInSequence',
              Steps: {
                __class__: 'Array',
                Step: [
                  { __class__: 'CBrickPlugInWaitForMultipleHits', 'Hits To Wait For': 2 },
                  { __class__: 'CSetLocalVariable', 'Variable Name': 'done', Value: 1 },
                ],
              },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'hits' });
        const remaining = [];

        runtime.events.on('multiple-hits', (event) => remaining.push(event.remaining));
        runtime.start();
        runtime.hit(layout.find('Hits'));

        if (layout.find('Hits').variable('done') !== 0) throw new Error('woke too early');

        runtime.hit(layout.find('Hits'));

        if (layout.find('Hits').variable('done') !== 1) throw new Error('did not wake');
        if (remaining.join() !== '1,0') throw new Error(remaining.join());
      },
    ],
    [
      'the round can disallow its automatic power-ups from dropping',
      () => {
        const catalogue = PowerUpCatalogue.from(
          new Map([
            [
              'Auto.PowerUp',
              {
                __class__: 'CPowerUpFast',
                Name: 'Automatic',
                'New Speed': 1.2,
                'Occurrence Frequency Weighting': 1,
              },
            ],
            [
              'Other.PowerUp',
              {
                __class__: 'CPowerUpSlow',
                Name: 'Other',
                'New Speed': 0.8,
                'Occurrence Frequency Weighting': 1,
              },
            ],
          ]),
        );
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          'Automatic Power Ups': { __class__: 'Array', Automatic: 'Automatic' },
          'Disallow Automatic Power-Ups': 1,
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickPowerup',
              Name: 'Drop',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
              'Forced Power-Ups': {
                __class__: 'Array',
                'Forced Power-Up': 'Automatic',
              },
            },
          },
        });
        const simulation = Simulation.start(layout, { seed: 'auto', powerUps: catalogue });

        simulation.script.destroy(layout.find('Drop'));

        if (simulation.drops.includes('Automatic')) throw new Error('automatic power-up dropped');
        if (simulation.drops.length !== 1) throw new Error(simulation.drops.join());
      },
    ],
    [
      'a probe power-up equips the ball plug-in',
      () => {
        const layout = round([]);
        const simulation = Simulation.start(layout, { seed: 'probe' });
        const probe = {
          __class__: 'CPowerUpProbe',
          Name: 'Probe',
          'Ball Plug In': { __class__: 'CBallPlugInProbe' },
          'Occurrence Frequency Weighting': 1,
        };
        const catalogue = PowerUpCatalogue.from(new Map([['Probe.PowerUp', probe]]));

        simulation.powerUps = catalogue;
        simulation.drops.push('Probe');
        simulation.collectPowerUp();

        if (simulation.ballPlugin?.__class__ !== 'CBallPlugInProbe') {
          throw new Error('probe did not attach');
        }
      },
    ],
    [
      'a brick waiting for multiple hits survives the early hits',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Armored',
            'Brick Position': [400, 300],
            'Style Sheet': 'a',
            'Scale X': 1,
            'Scale Y': 1,
            PlugIns: {
              __class__: 'CBrickPlugInSequence',
              Steps: {
                __class__: 'Array',
                Step: [
                  { __class__: 'CBrickPlugInWaitForMultipleHits', 'Hits To Wait For': 2 },
                  {
                    __class__: 'CBrickPlugInSpawnFloatingText',
                    Message: { __class__: 'CExpressionDisplayableText', Text: 'broken' },
                  },
                ],
              },
            },
          },
        ]);
        const simulation = Simulation.start(layout, { seed: 'armored' });
        const seen = [];

        simulation.on('floating-text', (event) => seen.push(event.message));
        simulation.launch();

        for (let hit = 1; hit <= 2; hit += 1) {
          const ball = simulation.balls[0];

          simulation.elapsed += 0.1;
          ball.position = new Vector(400, 305);
          ball.velocity = new Vector(0, -300);
          simulation.step(1 / 60);

          if (simulation.bricks.length !== 1) throw new Error(`brick broke on hit ${hit}`);
        }

        if (seen.join() !== 'broken') throw new Error(seen.join());
      },
    ],
    [
      'waiting for a brick to be destroyed wakes the sequence',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Waiter',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInSequence',
              Steps: {
                __class__: 'Array',
                Step: [
                  {
                    __class__: 'CBrickPlugInWaitForBrickToBeDestroyed',
                    'Trigger Brick': { __class__: 'CScriptReferenceToTarget', Name: 'Target' },
                  },
                  {
                    __class__: 'CBrickPlugInSpawnFloatingText',
                    Message: { __class__: 'CExpressionDisplayableText', Text: 'woke' },
                  },
                ],
              },
            },
          },
          {
            __class__: 'CBrickNormal',
            Name: 'Target',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'wait-destroy' });
        const seen = [];

        runtime.events.on('floating-text', (event) => seen.push(event.message));
        runtime.start();
        runtime.destroy(layout.find('Target'));

        if (seen.join() !== 'woke') throw new Error(seen.join());
      },
    ],
    [
      'the editor aligns, flips and reorders a selection',
      () => {
        const layout = round([
          { __class__: 'CBrickNormal', Name: 'A', 'Brick Position': [0, 0], 'Style Sheet': 'a' },
          {
            __class__: 'CBrickNormal',
            Name: 'B',
            'Brick Position': [100, 20],
            'Style Sheet': 'a',
          },
          {
            __class__: 'CBrickNormal',
            Name: 'C',
            'Brick Position': [200, 40],
            'Style Sheet': 'a',
          },
        ]);
        const editor = new LevelBuilder(layout);

        editor.select(layout.bricks);
        if (editor.alignLeft() !== 3) throw new Error('align');
        if (layout.find('B').position.x !== 0) throw new Error('not aligned');

        layout.find('A').moveTo(new Vector(0, 0));
        layout.find('B').moveTo(new Vector(100, 20));
        layout.find('C').moveTo(new Vector(200, 40));
        editor.select(layout.bricks);
        editor.flipHorizontal();
        if (layout.find('B').position.x !== 100) throw new Error('flip');

        editor.select([layout.find('A')]);
        editor.bringToFront();
        if (layout.bricks[layout.bricks.length - 1].name !== 'A') throw new Error('z-order');
        editor.undo();
        if (layout.bricks[layout.bricks.length - 1].name !== 'C') throw new Error('undo z-order');

        if (editor.selectByType('CBrickNormal').selection.size !== 3)
          throw new Error('select type');
        if (editor.selectByTint([255, 255, 255]).selection.size !== 3) {
          throw new Error('select tint');
        }
      },
    ],
    [
      'floating text and display values evaluate their expressions',
      () => {
        const layout = round([
          {
            __class__: 'CBrickNormal',
            Name: 'Text',
            'Brick Position': [0, 0],
            'Style Sheet': 'a',
            PlugIns: {
              __class__: 'CBrickPlugInSimultaneous',
              'Simultaneous PlugIns': {
                __class__: 'Array',
                'Simultaneous PlugIn': [
                  {
                    __class__: 'CBrickPlugInSpawnFloatingText',
                    Message: { __class__: 'CExpressionDisplayableText', Text: 'Hello' },
                  },
                  {
                    __class__: 'CBrickPlugInDisplayValue',
                    Value: { __class__: 'CExpressionNumber', Value: 42 },
                  },
                ],
              },
            },
          },
        ]);
        const runtime = new ScriptRuntime(layout, { seed: 'text' });
        let text;
        let value;

        runtime.events.on('floating-text', (event) => (text = event.message));
        runtime.events.on('display-value', (event) => (value = event.value));
        runtime.start();

        if (text !== 'Hello') throw new Error(String(text));
        if (value !== 42) throw new Error(String(value));
      },
    ],
  ];
}

/**
 * Asserts the expression interpreter.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function expressionAssertions() {
  const layout = new BrickLayout(fixture());
  const context = { level: layout, resolve: (name) => layout.find(name) };

  return [
    [
      'arithmetic keeps the file semantics',
      () => {
        const add = { __class__: 'CExpressionAdd', 'Operand A': 2, 'Operand B': 3 };
        const divide = { __class__: 'CExpressionDivide', 'Operand A': 1, 'Operand B': 0 };

        if (evaluateNumber(add, context) !== 5) throw new Error('add');
        if (evaluateNumber(divide, context) !== 0) throw new Error('divide by zero');
      },
    ],
    [
      'modulo is the operator the documentation describes',
      () => {
        const modulo = { __class__: 'CExpressionModulo', 'Operand A': 7, 'Operand B': 3 };

        if (evaluateNumber(modulo, context) !== 1) throw new Error('modulo');
      },
    ],
    [
      'comparisons return 0 or 1',
      () => {
        const less = { __class__: 'CExpressionIfLessThan', 'Operand A': 1, 'Operand B': 2 };

        if (evaluateNumber(less, context) !== 1) throw new Error('less');
      },
    ],
    [
      'an unknown node evaluates to undefined',
      () => {
        if (evaluate({ __class__: 'CNope' }, context) !== undefined) throw new Error('unknown');
        if (evaluateNumber({ __class__: 'CNope' }, context, 7) !== 7) throw new Error('fallback');
      },
    ],
    [
      'a ternary picks a branch',
      () => {
        const node = {
          __class__: 'CExpressionIfThen',
          Condition: { __class__: 'CExpressionIfEqualTo', 'Operand A': 1, 'Operand B': 1 },
          'If True': 10,
          'If False': 20,
        };

        if (evaluateNumber(node, context) !== 10) throw new Error('then');
      },
    ],
    [
      'a duration is formatted for the scoreboard',
      () => {
        if (formatDuration(0) !== '0:00') throw new Error(formatDuration(0));
        if (formatDuration(65) !== '1:05') throw new Error(formatDuration(65));
      },
    ],
  ];
}

/**
 * Asserts the random generator is reproducible.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function randomAssertions() {
  return [
    [
      'the same seed produces the same sequence',
      () => {
        const a = new Random('level-1');
        const b = new Random('level-1');
        const first = [a.next(), a.next(), a.next()];
        const second = [b.next(), b.next(), b.next()];

        if (first.join() !== second.join()) throw new Error('diverged');
        if (new Set(first).size === 1) throw new Error('not random');
      },
    ],
    [
      'different seeds diverge',
      () => {
        if (new Random('a').next() === new Random('b').next()) throw new Error('collision');
      },
    ],
    [
      'next stays in [0, 1)',
      () => {
        const random = new Random('x');

        for (let index = 0; index < 1000; index += 1) {
          const value = random.next();
          if (value < 0 || value >= 1) throw new Error(String(value));
        }
      },
    ],
    [
      'integer respects both bounds',
      () => {
        const random = new Random('dice');
        const seen = new Set();

        for (let index = 0; index < 600; index += 1) seen.add(random.integer(1, 6));

        if (seen.size !== 6) throw new Error([...seen].sort().join());
      },
    ],
    [
      'weighted follows the weight',
      () => {
        const random = new Random('weighted');
        const counts = new Map([
          ['a', 0],
          ['b', 0],
        ]);

        for (let index = 0; index < 4000; index += 1) {
          const pick = random.weighted(['a', 'b'], (item) => (item === 'a' ? 3 : 1));
          counts.set(pick, counts.get(pick) + 1);
        }

        const ratio = counts.get('a') / counts.get('b');
        if (ratio < 2.5 || ratio > 3.5) throw new Error(`ratio ${ratio.toFixed(2)}`);
      },
    ],
    [
      'a zero weight is never drawn',
      () => {
        const random = new Random('zero');

        for (let index = 0; index < 100; index += 1) {
          if (random.weighted(['a', 'b'], (item) => (item === 'a' ? 0 : 1)) !== 'b') {
            throw new Error('drew a zero weight');
          }
        }
      },
    ],
    [
      'shuffle keeps every element',
      () => {
        const random = new Random('shuffle');
        const shuffled = random.shuffle([1, 2, 3, 4, 5]);

        if (shuffled.slice().sort().join() !== '1,2,3,4,5') throw new Error(shuffled.join());
      },
    ],
  ];
}

/**
 * Builds the power-ups the dump would hand over.
 *
 * The catalogue is read from the game, so the fixture only has to look like
 * the documents the builder writes — not like the retail data.
 *
 * @returns {PowerUpCatalogue} The catalogue.
 */
function catalogue() {
  return PowerUpCatalogue.from(
    new Map([
      [
        'Spark Ball.PowerUp',
        {
          __class__: 'CPowerUpAddPlugInToBall',
          Name: 'Spark Ball',
          'Occurrence Frequency Weighting': 3,
          'Is A Level Breaker': 1,
          'Collection Score': 200,
          'Plug-In to add to balls': { __class__: 'CBallPlugInSpark' },
        },
      ],
      [
        'Magnet.PowerUp',
        {
          __class__: 'CPowerUpBallCatcher',
          Name: 'Magnet',
          'Occurrence Frequency Weighting': 14,
          'Is A Level Breaker': 0,
        },
      ],
      [
        'Blaster.PowerUp',
        {
          __class__: 'CPowerUpAddAccessoryToShip',
          Name: 'Blaster',
          'Occurrence Frequency Weighting': 10,
          'Ship Accessory': {
            __class__: 'CAccessoryGunLaser',
            'Min Time Between Shots': 0.2,
            'Maximum Number Of Guns': 10,
            'Shot Sound': 'Test Shot',
            'Shot Type': { __class__: 'CShotGunLaser', 'Shot Speed': 500, 'Shots Hit Ball': 0 },
          },
        },
      ],
      [
        'Plain Ball.PowerUp',
        {
          __class__: 'CPowerUpNormalBall',
          Name: 'Plain Ball',
          'Occurrence Frequency Weighting': 14,
        },
      ],
      [
        '!None.PowerUp',
        {
          __class__: 'CPowerUpBase',
          Name: '!Use Test Defaults',
          'Occurrence Frequency Weighting': 0,
        },
      ],
    ]),
  );
}

/**
 * Asserts the power-up reader and its draw.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function powerUpAssertions() {
  const all = catalogue();

  return [
    [
      'a power-up is read from its document',
      () => {
        const spark = all.get('Spark Ball');

        if (spark === undefined) throw new Error('not found');
        if (spark.kind !== 'ball') throw new Error(spark.kind);
        if (spark.weight !== 3) throw new Error(String(spark.weight));
        if (!spark.breaks) throw new Error('breaks');
        if (spark.score !== 200) throw new Error('score');
        if (spark.plugin?.__class__ !== 'CBallPlugInSpark') throw new Error('plugin');
      },
    ],
    [
      'the kind is derived from the class',
      () => {
        if (all.get('Magnet')?.kind !== 'paddle') throw new Error('paddle');
        if (all.get('Blaster')?.kind !== 'ship') throw new Error('ship');
        if (all.get('Plain Ball')?.kind !== 'reset') throw new Error('reset');
        if (all.get('!Use Test Defaults')?.kind !== 'none') throw new Error('none');
      },
    ],
    [
      'a weapon exposes the shot it fires',
      () => {
        const gun = all.get('Blaster');
        const shot = gun?.accessory;

        if (shot === undefined) throw new Error('no accessory');
        if (shot.__class__ !== 'CAccessoryGunLaser') throw new Error('accessory');
        if (gun?.shot?.__class__ !== 'CShotGunLaser') throw new Error('shot');
      },
    ],
    [
      'the sentinel is never a candidate',
      () => {
        if (all.candidates().some((candidate) => candidate.kind === 'none')) {
          throw new Error('kept the sentinel');
        }
      },
    ],
    [
      'disallowing a level breaker removes it from the pool',
      () => {
        const allowed = all.candidates({ allowLevelBreakers: false });

        if (allowed.some((candidate) => candidate.breaks)) throw new Error('kept a level breaker');
        if (allowed.length === 0) throw new Error('removed everything');
      },
    ],
    [
      'the round-wide disallowed list wins',
      () => {
        const allowed = all.candidates({ disallowed: ['Magnet'] });

        if (allowed.some((candidate) => candidate.name === 'Magnet')) {
          throw new Error('kept Magnet');
        }
      },
    ],
    [
      'a draw returns a candidate',
      () => {
        const random = new Random('draw');
        const allowed = new Set(all.candidates().map((candidate) => candidate.name));

        for (let index = 0; index < 200; index += 1) {
          if (!allowed.has(all.draw(random).name)) throw new Error('drew a stranger');
        }
      },
    ],
    [
      'a power-up can be read on its own',
      () => {
        const powerUp = PowerUp.from(all.get('Magnet')?.raw, 'Magnet');

        if (!(powerUp instanceof PowerUp)) throw new Error('not a PowerUp');
        if (powerUp.name !== 'Magnet') throw new Error(powerUp.name);
        if (powerUp.kind !== 'paddle') throw new Error(powerUp.kind);
        if (PowerUp.from(undefined).name !== '') throw new Error('undefined');
      },
    ],
  ];
}

/**
 * Asserts the lottery tables.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function lotteryAssertions() {
  const raw = {
    __class__: 'CBrickLayout',
    DynamicProperties: {
      'Lottery Lists': {
        __class__: 'CLotteryLists',
        'Lottery Lists List': {
          __class__: 'Array',
          'Lottery Lists': [
            {
              __class__: 'CLotteryList',
              'Group Name': 'LotteryTest',
              'Powerup Indexes List': {
                __class__: 'Array',
                Powerup: ['Spark Ball', 'Bounce Ball'],
              },
            },
          ],
        },
      },
    },
  };

  return [
    [
      'a round reads its lottery tables',
      () => {
        const lottery = Lottery.fromLayout(new BrickLayout(raw));

        if (!lottery.has('LotteryTest')) throw new Error('missing group');
        if (lottery.pool('LotteryTest').join() !== 'Spark Ball,Bounce Ball') {
          throw new Error('pool');
        }
      },
    ],
    [
      'a draw comes from the pool',
      () => {
        const lottery = Lottery.fromLayout(new BrickLayout(raw));
        const random = new Random('lottery');

        for (let index = 0; index < 50; index += 1) {
          const prize = lottery.draw('LotteryTest', random);
          if (!['Spark Ball', 'Bounce Ball'].includes(prize)) throw new Error(prize);
        }
      },
    ],
    [
      'an unknown group falls back to the catalogue',
      () => {
        const lottery = new Lottery(new Map(), catalogue());
        const prize = lottery.draw('Nope', new Random('fallback'));

        if (catalogue().get(prize) === undefined) throw new Error(String(prize));
      },
    ],
  ];
}

/**
 * Asserts the ship and its accessories.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function shipAssertions() {
  return [
    [
      'a ship reads its sheet',
      () => {
        const ship = Ship.from({
          'Ship Sequence': 'Player Ship/Test Rig',
          'Ship Has Larger Engines': 1,
          'Ship Specialty Power-Ups': { 'Ship Specialty Power-Up': ['Blaster', 'Freeze'] },
          'Ship Specialty Description': 'Test Bumper',
        });

        if (ship.sequence !== 'Player Ship/Test Rig') throw new Error('sequence');
        if (!ship.hasLargerEngines) throw new Error('engines');
        if (ship.specialties.join() !== 'Blaster,Freeze') throw new Error('specialties');
        if (ship.description !== 'Test Bumper') throw new Error('description');
      },
    ],
    [
      'mounting stacks and unmounting pops',
      () => {
        const ship = new Ship();
        const gun = { __class__: 'CAccessoryGunBasicDual' };
        const big = { __class__: 'CAccessoryBigGun' };

        ship.mount(gun);
        ship.mount(big);

        if (ship.weapon?.type !== 'CAccessoryBigGun') throw new Error('mount');
        if (ship.dismount()?.type !== 'CAccessoryBigGun') throw new Error('dismount');
        if (ship.weapon?.type !== 'CAccessoryGunBasicDual') throw new Error('stack');
      },
    ],
    [
      'a power-up can be mounted directly',
      () => {
        const ship = new Ship();
        const gun = catalogue().get('Blaster');

        if (ship.mount(gun)?.type !== 'CAccessoryGunLaser') throw new Error('mount');
      },
    ],
    [
      'an unknown accessory is ignored',
      () => {
        const ship = new Ship();

        if (ship.mount(undefined) !== undefined) throw new Error('mounted a stranger');
        if (ship.weapon !== undefined) throw new Error('weapon');
      },
    ],
    [
      'the accessory exposes what it fires',
      () => {
        const accessory = ShipAccessory.from({
          __class__: 'CAccessoryGunLaser',
          'Min Time Between Shots': 0.2,
          'Maximum Number Of Guns': 10,
          'Shot Type': { __class__: 'CShotGunLaser', 'Shot Speed': 500 },
        });

        if (accessory?.cooldown !== 0.2) throw new Error('cooldown');
        if (accessory?.max !== 10) throw new Error('max');
        if (accessory?.shot?.type !== 'CShotGunLaser') throw new Error('shot');
        if (accessory?.shot?.speed !== 500) throw new Error('speed');
      },
    ],
    [
      'a projectile reads its node',
      () => {
        const shot = Projectile.from({ __class__: 'CShotBasic', 'Shot Speed': 400 });

        if (shot?.type !== 'CShotBasic') throw new Error('type');
        if (shot?.speed !== 400) throw new Error('speed');
        if (Projectile.from(undefined) !== undefined) throw new Error('undefined');
      },
    ],
    [
      'a projectile angle follows its strategy',
      () => {
        const absolute = { __class__: 'CProjectileAngleAbsoluteAngle', Angle: 90 };
        const towards = { __class__: 'CProjectileAngleTowardsTarget' };

        if (projectileAngle(absolute) !== 90) throw new Error('absolute');
        if (projectileAngle(towards, { origin: { x: 0, y: 0 }, target: { x: 1, y: 0 } }) !== 90) {
          throw new Error('towards');
        }
        if (projectileAngle(undefined, { angle: 45 }) !== 45) throw new Error('current');
      },
    ],
  ];
}

/**
 * Asserts the frame selectors and the movement strategies.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function animationAssertions() {
  return [
    [
      'a still frame never moves',
      () => {
        const selector = FrameSelector.from({ __class__: 'CStillFrameSelector', Frame: 4 });

        if (selector.frameAt(0) !== 4) throw new Error('frame 0');
        if (selector.frameAt(99) !== 4) throw new Error('frame 99');
      },
    ],
    [
      'a loop wraps around',
      () => {
        const selector = FrameSelector.from({
          __class__: 'CLoopFrameSelector',
          Image: 'x',
          Speed: 2,
          'Start Frame': 0,
        });

        if (selector.frameAt(0, { frames: 4 }) !== 0) throw new Error('0');
        if (selector.frameAt(0.5, { frames: 4 }) !== 1) throw new Error('1');
        if (selector.frameAt(2, { frames: 4 }) !== 0) throw new Error('wrap');
      },
    ],
    [
      'a ping-pong bounces off the last frame',
      () => {
        const selector = FrameSelector.from({
          __class__: 'CPingPongFrameSelector',
          Image: 'x',
          Speed: 1,
        });

        const frames = [0, 0.5, 1, 1.5, 2].map((time) => selector.frameAt(time, { frames: 4 }));

        if (frames.join() !== '0,0,1,1,2') throw new Error(frames.join());
      },
    ],
    [
      'an orbit turns at the speed it was given',
      () => {
        const perRotation = { __class__: 'CSecondsPerRotationOrbitSpeed', Speed: 2 };

        if (orbitAngle(perRotation, 1) !== 180) throw new Error(String(orbitAngle(perRotation, 1)));
        if (orbitAngle(undefined, 1) !== 0) throw new Error('unknown');
      },
    ],
    [
      'a leg lasts as long as the strategy says',
      () => {
        if (
          legDuration({ __class__: 'CPixelsPerSecondMoveBetweenPointsSpeed', speed: 10 }, 100) !==
          10
        ) {
          throw new Error('pixels');
        }

        if (
          legDuration({ __class__: 'CSecondsPerLegMoveBetweenPointsSpeed', Speed: 3 }, 100) !== 3
        ) {
          throw new Error('seconds');
        }

        if (legDuration(undefined, 100) !== 0) throw new Error('unknown');
      },
    ],
    [
      'a scale strategy reads its node',
      () => {
        if (scaleOf({ __class__: 'CScaleTypeProportionate', by: 2 }) !== 2) throw new Error('by');
        if (scaleOf(undefined, { current: 3 }) !== 3) throw new Error('current');
      },
    ],
    [
      'a face angle points at the target',
      () => {
        const right = faceAngle(
          { __class__: 'CFaceAngleTowardsPosition', Position: [100, 0] },
          { origin: { x: 0, y: 0 } },
        );

        if (Math.round(right) !== 90) throw new Error(String(right));
      },
    ],
  ];
}

/**
 * Asserts the scenery and the event bus.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function sceneryAssertions() {
  return [
    [
      'a group is flattened into draw order',
      () => {
        const scenery = Scenery.from({
          __class__: 'CDecorationSet',
          Size: [1000, 800],
          Decorations: {
            __class__: 'Array',
            Decoration: [
              { __class__: 'CDecorationShape' },
              {
                __class__: 'CDecorationGroup',
                'Decoration Group': {
                  __class__: 'Array',
                  'Grouped Decoration': [{ __class__: 'CDecal' }, { __class__: 'CDecal' }],
                },
              },
            ],
          },
        });

        if (scenery.shapes.length !== 1) throw new Error('shapes');
        if (scenery.decals.length !== 2) throw new Error('decals');
        if (scenery.size.toString() !== '(1000, 800)') throw new Error('size');
        if (scenery.isEmpty) throw new Error('empty');
      },
    ],
    [
      'an empty set is empty',
      () => {
        if (!Scenery.from(undefined).isEmpty) throw new Error('undefined');
        if (!Scenery.from('').isEmpty) throw new Error('string');
      },
    ],
    [
      'a listener receives the event it asked for',
      () => {
        const events = new Events();
        const seen = [];

        events.on('hit', (value) => seen.push(value));
        events.emit('hit', 1);
        events.emit('miss', 2);
        events.emit('hit', 3);

        if (seen.join() !== '1,3') throw new Error(seen.join());
      },
    ],
    [
      'a listener can be removed',
      () => {
        const events = new Events();
        let count = 0;
        const off = events.on('x', () => (count += 1));

        events.emit('x');
        off();
        events.emit('x');

        if (count !== 1) throw new Error(String(count));
      },
    ],
    [
      'once fires a single time',
      () => {
        const events = new Events();
        let count = 0;

        events.once('x', () => (count += 1));
        events.emit('x');
        events.emit('x');

        if (count !== 1) throw new Error(String(count));
      },
    ],
    [
      'the history can be replayed',
      () => {
        const events = new Events();

        events.emit(GAME_EVENTS.RoundStarted);
        events.emit(GAME_EVENTS.BrickDestroyed, { name: 'Wall' });

        const history = events.drain();
        if (history.length !== 2) throw new Error(String(history.length));

        const replay = new Events();
        let destroyed = 0;

        replay.on(GAME_EVENTS.BrickDestroyed, () => (destroyed += 1));
        replay.replay(history);

        if (destroyed !== 1) throw new Error(String(destroyed));
      },
    ],
  ];
}

/**
 * Asserts the particle generators.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function particleAssertions() {
  const pgen = {
    __class__: 'CParticleGeneratorInfo',
    Particles: 4,
    Velocity: 85,
    'Cone Angle': Math.PI / 2,
    'Fraction Of Life Spent Fading Out': 0.5,
    'Particle Types': {
      __class__: 'Array',
      'Array Item': [
        { __class__: 'CParticleType', 'Particle Type': 'Effects/Sparks/One', Weight: 10 },
        { __class__: 'CParticleType', 'Particle Type': '!None', Weight: 10 },
      ],
    },
  };

  return [
    [
      'a generator reads its file',
      () => {
        const generator = ParticleGenerator.from(pgen, 'sparks');

        if (generator.count !== 4) throw new Error('count');
        if (generator.velocity !== 85) throw new Error('velocity');
        if (generator.fade !== 0.5) throw new Error('fade');
        if (generator.types.length !== 1) throw new Error('types');
      },
    ],
    [
      'the !None padding is dropped',
      () => {
        const generator = ParticleGenerator.from(pgen);

        if (generator.types.some((type) => type.image === '!None')) throw new Error('kept !None');
      },
    ],
    [
      'a burst spawns one particle per count',
      () => {
        const particles = ParticleGenerator.from(pgen).spawn(new Random('spark'));

        if (particles.length !== 4) throw new Error(String(particles.length));
        if (particles[0].image !== 'Effects/Sparks/One') throw new Error('image');
      },
    ],
    [
      'a generator without a sprite is empty',
      () => {
        if (!ParticleGenerator.from({ Particles: 4 }).isEmpty) throw new Error('no types');
        if (
          !ParticleGenerator.from({ Particles: 0, 'Particle Types': pgen['Particle Types'] })
            .isEmpty
        ) {
          throw new Error('no count');
        }
      },
    ],
    [
      'the system looks a generator up by name',
      () => {
        const system = new ParticleSystem([ParticleGenerator.from(pgen, 'sparks')]);

        if (system.size !== 1) throw new Error('size');
        if (system.spawn('sparks', new Random('x')).length !== 4) throw new Error('spawn');
        if (system.spawn('nope', new Random('x')).length !== 0) throw new Error('unknown');
      },
    ],
  ];
}

/**
 * Asserts the music picker and its cross-fade.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function musicAssertions() {
  return [
    [
      'a picker reads its node',
      () => {
        const choose = MusicPicker.from({
          __class__: 'CMusicPickerChooseMusic',
          'Music To Play': 'Test/Theme.ogg',
        });

        if (choose.mode !== 'choose') throw new Error('mode');
        if (choose.resolve() !== 'Test/Theme.ogg') throw new Error('track');
        if (MusicPicker.from({ __class__: 'CMusicPickerNoMusic' }).mode !== 'none') {
          throw new Error('none');
        }
      },
    ],
    [
      'silence wins over the fallback',
      () => {
        const silent = MusicPicker.from({ __class__: 'CMusicPickerNoMusic' });

        if (silent.resolve('x.ogg') !== undefined) throw new Error('silent');
        if (silent.isSilent !== true) throw new Error('isSilent');
      },
    ],
    [
      'the default picker uses the fallback',
      () => {
        const picker = MusicPicker.from({ __class__: 'CMusicPickerDefault' });

        if (picker.resolve('quest.ogg') !== 'quest.ogg') throw new Error('fallback');
      },
    ],
    [
      'a cross-fade moves the two volumes',
      () => {
        const mixer = new MusicMixer({ duration: 2 });

        mixer.play('a.ogg');
        mixer.update(2);
        mixer.play('b.ogg');

        if (mixer.outgoingVolume !== 1) throw new Error('start');

        mixer.update(1);
        if (Math.abs(mixer.outgoingVolume - 0.5) > 1e-9) throw new Error('middle out');
        if (Math.abs(mixer.incomingVolume - 0.5) > 1e-9) throw new Error('middle in');

        mixer.update(1);
        if (mixer.current !== 'b.ogg') throw new Error('end');
        if (mixer.isCrossfading) throw new Error('still fading');
      },
    ],
    [
      'a mixer never repeats the track it is playing',
      () => {
        const data = new MusicMixerData(['a', 'b', 'c']);
        const random = new Random('mix');

        for (let index = 0; index < 50; index += 1) {
          const track = data.next(random);
          const next = data.next(random);
          if (track === next) throw new Error('repeated');
        }
      },
    ],
  ];
}

/**
 * Asserts the rank table and the round counters.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function progressionAssertions() {
  const ranks = {
    __class__: 'CRanks',
    Ranks: {
      __class__: 'Array',
      Rank: [
        { Name: 'Trainee', 'Experience Points': 0, 'Ship Style Sheet To Unlock': '!None' },
        {
          Name: 'Cadet',
          'Experience Points': 6,
          'Ship Style Sheet To Unlock': 'Player Ship/Test Craft',
          'Ball To Unlock': '!None',
        },
        { Name: 'Ace', 'Experience Points': 20, 'Ball To Unlock': 'Ball/Test Ball' },
      ],
    },
  };

  const stats = { Players: { Player: { 'Experience Points': 10 } } };

  return [
    [
      'the rank table is read and sorted',
      () => {
        const progress = Progression.from(stats, ranks);

        if (progress.ranks.length !== 3) throw new Error('length');
        if (progress.ranks[0].name !== 'Trainee') throw new Error('order');
        if (progress.experience !== 10) throw new Error('experience');
      },
    ],
    [
      'the current rank is the highest one reached',
      () => {
        const progress = Progression.from(stats, ranks);

        if (progress.rankFor()?.name !== 'Cadet') throw new Error(progress.rankFor()?.name);
        if (progress.rankFor(0)?.name !== 'Trainee') throw new Error('zero');
        if (progress.rankFor(999)?.name !== 'Ace') throw new Error('max');
      },
    ],
    [
      'the next rank reports the distance',
      () => {
        const progress = Progression.from(stats, ranks);
        const next = progress.nextRank();

        if (next?.rank.name !== 'Ace') throw new Error('rank');
        if (next.remaining !== 10) throw new Error(String(next.remaining));
        if (progress.nextRank(999) !== undefined) throw new Error('past the end');
      },
    ],
    [
      '!None is not an unlock',
      () => {
        const progress = Progression.from(stats, ranks);
        const unlocks = progress.unlocked(999);

        if (unlocks.ships.join() !== 'Player Ship/Test Craft')
          throw new Error(unlocks.ships.join());
        if (unlocks.balls.join() !== 'Ball/Test Ball') throw new Error(unlocks.balls.join());
      },
    ],
    [
      'progress towards the next rank is a fraction',
      () => {
        const progress = Progression.from(stats, ranks);

        if (Math.abs(progress.progress - 2 / 7) > 1e-9) throw new Error(String(progress.progress));
      },
    ],
    [
      'the round counters serialise the way CWinStats stores them',
      () => {
        const round = new RoundStats();

        round.bricksDestroyed = 12;
        round.ringsFound = 3;
        round.totalRings = 5;
        round.ballsRemaining = 1;

        const json = round.toJSON();

        if (json.BricksDestroyed !== '12') throw new Error('bricks');
        if (json.RingPercent !== '60') throw new Error(json.RingPercent);
        if (!round.isCleared) throw new Error('cleared');
        if (Math.abs(round.ringPercent - 0.6) > 1e-9) throw new Error('percent');
      },
    ],
  ];
}

/**
 * Asserts the level set cache and the profile fields the save covers.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function saveAssertions() {
  const text = [
    'CRoundSetInfoCache',
    '{',
    '\tLevel Sets=Array',
    '\t{',
    '\t\tItem Count=2',
    '\t\tLevel Set=CRoundSetInfoCacheItem',
    '\t\t{',
    '\t\t\tFile Name=1 Main 1 Ricochet Station',
    '\t\t\tAuthor=Reflexive',
    '\t\t\tDescription=',
    '\t\t\tTotal Rounds In Set=14',
    '\t\t}',
    '\t\tLevel Set=CRoundSetInfoCacheItem',
    '\t\t{',
    '\t\t\tFile Name=1 Main 2 Planet',
    '\t\t\tAuthor=',
    '\t\t\tDescription=',
    '\t\t\tTotal Rounds In Set=11',
    '\t\t}',
    '\t}',
    '}',
    '',
  ].join('\r\n');

  return [
    [
      'Levelsets.dat round-trips through the shared container',
      () => {
        const buffer = encodeLevelsets(text);
        const json = levelsetsToJson(buffer, { coerce: false });
        const catalogue = LevelsetCatalogue.from(json);

        if (catalogue.size !== 2) throw new Error(String(catalogue.size));
        if (catalogue.names[1] !== '1 Main 2 Planet') throw new Error(catalogue.names.join());
        if (catalogue.get('1 Main 1 Ricochet Station')?.totalRounds !== 14) {
          throw new Error('totalRounds');
        }
        if (Levelset.from(undefined).fileName !== '') throw new Error('blank');

        const back = levelsetsToJson(jsonToLevelsets(json), { coerce: false });
        if (JSON.stringify(back) !== JSON.stringify(json)) throw new Error('round-trip');
      },
    ],
    [
      'the profile exposes every Stats.dat block',
      () => {
        const profile = new Profile({
          'Current Player': 0,
          'Demo Time Extensions': 1,
          'Program Launches Since Version Check': 2,
          'All Players Totals': { 'Bricks Destroyed': 3 },
          'All Players Best': { 'Bricks Destroyed': 4 },
          'Current Game': { 'Bricks Destroyed': 5 },
          SessionID: 6,
          'Program Launches': 7,
          'Frames Running': 8,
          'Frames Played': 9,
          'Frames Played Mouse Party': 10,
          Players: {
            Player: {
              Name: 'Pilot',
              'Experience Points': 10,
              'Quest Selected': 'Rounds/Episode 2',
              'Selected Round Set': 'Rounds/Planet',
              'A RoundSet Has Been Selected': 1,
              'Last Selected Game Type': 'GameTypes/Quest',
              'Has Seen Suggest Other Modes': 1,
              CatalogFilter: {
                __class__: 'CCatalogFilter',
                'Game Version': 'All Games',
              },
              'Stats For Quests': {
                Quest: [{ 'Quest Name': 'Ricochet Infinity', 'Num Lives Left': 2 }],
              },
              'Stats For Round Sets': {
                'Round Set': {
                  'Round Set Name': 'Planet',
                  'Suspended Game': { 'Starting Round Number': 3 },
                  'Career Best': {
                    'Bricks Destroyed': 12,
                    'Balls Lost': 2,
                    'Num Lives Left': 1,
                    'Seconds Played': 30,
                    'Points Scored': 99,
                  },
                },
              },
              'Dynamic Properties': {
                'Tutorial History': {
                  'Have Been Displayed': { 'Has Been Displayed': ['Editor'] },
                },
                'Achievement History': { 'Have Been Earned': { __class__: 'Array' } },
                'Achievement Work Variables': { 'Powerups Caught': 1 },
              },
            },
          },
        });

        if (profile.currentPlayer !== 0) throw new Error('currentPlayer');
        if (profile.demoTimeExtensions !== 1) throw new Error('demoTimeExtensions');
        if (profile.programLaunchesSinceVersionCheck !== 2) throw new Error('version check');
        if (profile.programLaunches !== 7) throw new Error('programLaunches');
        if (profile.framesRunning !== 8) throw new Error('framesRunning');
        if (profile.framesPlayed !== 9) throw new Error('framesPlayed');
        if (profile.framesPlayedMouseParty !== 10) throw new Error('framesPlayedMouseParty');
        if (profile.framesPlayedMultiplayer !== 10) throw new Error('framesPlayedMultiplayer');
        if (profile.sessionId !== 6) throw new Error('sessionId');
        if (profile.allPlayersTotals['Bricks Destroyed'] !== 3) throw new Error('totals');
        if (profile.allPlayersBest['Bricks Destroyed'] !== 4) throw new Error('best');
        if (profile.currentGame['Bricks Destroyed'] !== 5) throw new Error('currentGame');
        if (Object.keys(profile.urlDirectory).length !== 0) throw new Error('urlDirectory');
        if (profile.selectedQuest !== 'Rounds/Episode 2') throw new Error('selectedQuest');
        if (profile.selectedRoundSet !== 'Rounds/Planet') throw new Error('selectedRoundSet');
        if (!profile.hasSelectedRoundSet) throw new Error('hasSelectedRoundSet');
        if (profile.lastGameType !== 'GameTypes/Quest') throw new Error('lastGameType');
        if (profile.gameType.name !== 'GameTypes/Quest') throw new Error('gameType');
        if (profile.suspended.roundSet !== 'Planet') throw new Error('suspended round set');
        if (profile.suspended.round !== 3) throw new Error('suspended round');
        if ('__class__' in profile.catalogFilter) throw new Error('catalogFilter class');
        if (!profile.hasSeenSuggestOtherModes) throw new Error('hasSeenSuggestOtherModes');
        if (profile.quests.get('Ricochet Infinity')?.['Num Lives Left'] !== 2) {
          throw new Error('quests');
        }
        if (profile.tutorialHistory[0] !== 'Editor') throw new Error('tutorialHistory');
        if (profile.workVariables['Powerups Caught'] !== 1) throw new Error('workVariables');
        if (Object.keys(profile.achievementHistory).length === 0) {
          throw new Error('achievementHistory');
        }
        if (Object.keys(profile.winStats()).length !== 0) throw new Error('winStats');
        if (profile.toJSON() !== profile.raw) throw new Error('toJSON');

        const best = profile.statsFor('Planet');
        if (best.bricksDestroyed !== 12) throw new Error('statsFor bricks');
        if (best.ballsLost !== 2) throw new Error('statsFor balls');
        if (best.ballsRemaining !== 1) throw new Error('statsFor lives');
        if (best.totalTimePlayed !== 30) throw new Error('statsFor time');
        if (best.score !== 99) throw new Error('statsFor score');
      },
    ],
    [
      'SaveGame.progressFor uses the official completion and per-round metadata',
      () => {
        const save = new SaveGame({
          profile: {
            Players: {
              Player: {
                Name: 'Pilot',
                'Stats For Round Sets': {
                  'Round Set': [
                    {
                      'Round Set Name': 'Planet',
                      'Last Selected Starting Round': 3,
                      'Number Of Rounds Completed': 1,
                      'Which Rings Found Each Round': { 'Which Rings Found': [62, 54] },
                      'CRC For Ring Found Each Round': { 'CRC For Ring Found': [11, 22] },
                      'Rating Data': { __class__: 'CRatingData', overall_rating: 5 },
                      'Has Been Revealed': 1,
                      'Has Been Check Marked': 1,
                    },
                    {
                      'Round Set Name': 'Save 100',
                      'Number Of Rounds Completed': 1000,
                      'Which Rings Found Each Round': { __class__: 'Array' },
                    },
                    {
                      'Round Set Name': 'Partial',
                      'Number Of Rounds Completed': 0,
                      'Which Rings Found Each Round': { 'Which Rings Found': [3, 5] },
                    },
                  ],
                },
              },
            },
          },
          levelsets: {
            __class__: 'CRoundSetInfoCache',
            'Level Sets': {
              __class__: 'Array',
              'Item Count': 3,
              'Level Set': [
                {
                  __class__: 'CRoundSetInfoCacheItem',
                  'File Name': 'Planet',
                  'Total Rounds In Set': 2,
                },
                {
                  __class__: 'CRoundSetInfoCacheItem',
                  'File Name': 'Save 100',
                  'Total Rounds In Set': 14,
                },
                {
                  __class__: 'CRoundSetInfoCacheItem',
                  'File Name': 'Partial',
                  'Total Rounds In Set': 2,
                },
              ],
            },
          },
        });

        const planet = save.progressFor('Planet');
        if (planet.completedRounds !== 1) throw new Error('progressFor completedRounds');
        if (planet.recordedRounds !== 2) throw new Error('progressFor recordedRounds');
        if (planet.rings !== 9) throw new Error('progressFor rings');
        if (planet.totalRings !== 10) throw new Error('progressFor totalRings');
        if (planet.percent !== 0.5) throw new Error('progressFor percent');
        if (planet.completed) throw new Error('progressFor completed');
        if (!planet.revealed || !planet.checkMarked) throw new Error('progressFor flags');
        if (planet.lastSelectedStartingRound !== 3) throw new Error('progressFor last round');
        if (planet.ringCrcs.join() !== '11,22') throw new Error('progressFor ringCrcs');
        if (planet.ratingData.overall_rating !== 5) throw new Error('progressFor ratingData');

        const save100 = save.progressFor('Save 100');
        if (save100.completedRounds !== 1000) throw new Error('save100 completedRounds');
        if (save100.percent !== 1 || !save100.completed) throw new Error('save100 completed');
        if (save100.rings !== 0 || save100.totalRings !== 0) throw new Error('save100 rings');

        const partial = save.progressFor('Partial');
        if (partial.rings !== 4) throw new Error(`partial rings = ${partial.rings}`);
        if (partial.totalRings !== 10)
          throw new Error(`partial totalRings = ${partial.totalRings}`);
      },
    ],
  ];
}

/**
 * Asserts the audio graph.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function audioAssertions() {
  return [
    [
      'a sound resolves to itself',
      () => {
        const clip = AudioNode.from({ __class__: 'CAudioSound', Sound: 'a.wav' }).resolve(
          new Random('a'),
        );

        if (clip?.sound !== 'a.wav') throw new Error('sound');
        if (clip.volume !== 1 || clip.frequency !== 1) throw new Error('neutral');
      },
    ],
    [
      '!None is silence',
      () => {
        const node = AudioNode.from({ __class__: 'CAudioSound', Sound: '!None.wav' });

        if (node.resolve(new Random('a')) !== undefined) throw new Error('not silent');
      },
    ],
    [
      'volume and frequency compose',
      () => {
        const node = AudioNode.from({
          __class__: 'CAudioAdjustVolume',
          Volume: 0.5,
          Audio: { __class__: 'CAudioSound', Sound: 'a.wav' },
        });

        const clip = node.resolve(new Random('a'));

        if (clip.volume !== 0.5) throw new Error(String(clip.volume));
        if (clip.frequency !== 1) throw new Error('frequency');
      },
    ],
    [
      'a set picks one of its children',
      () => {
        const node = AudioNode.from({
          __class__: 'CAudioRandomFromSet',
          Audio: [
            { __class__: 'CAudioSound', Sound: 'a.wav' },
            { __class__: 'CAudioSound', Sound: 'b.wav' },
          ],
        });

        const random = new Random('set');
        const seen = new Set();

        for (let index = 0; index < 40; index += 1) seen.add(node.resolve(random).sound);

        if (seen.size !== 2) throw new Error([...seen].join());
      },
    ],
    [
      'an unknown node is silent',
      () => {
        if (AudioNode.from({ __class__: 'CNope' }).resolve(new Random('a')) !== undefined) {
          throw new Error('not silent');
        }
      },
    ],
  ];
}

/**
 * Asserts the background reader.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function backgroundAssertions() {
  const raw = {
    __class__: 'CBackgroundDefinition',
    'Draw Shadows': 1,
    'Shadow Offset': [10, 20],
    'Show Scoreboard': 0,
    'Background Image': 'Environments/Test Chamber/Backdrop',
    'Sprite Generators': {
      __class__: 'Array',
      'Array Item': [
        {
          Type: { CRandomDebrisAI: { Sequence: 'Debris', 'Min Speed': 100, 'Max Speed': 200 } },
          Count: 2,
          Layer: 'Background Sprites',
        },
      ],
    },
  };

  return [
    [
      'a background reads its flags',
      () => {
        const background = Background.from(raw);

        if (!background.drawsShadows) throw new Error('shadows');
        if (background.showsScoreboard) throw new Error('scoreboard');
        if (background.shadowOffset.x !== 10) throw new Error('offset');
      },
    ],
    [
      'a layer resolves to its image',
      () => {
        const background = Background.from(raw);

        if (background.layer('Background') !== 'Environments/Test Chamber/Backdrop') {
          throw new Error(String(background.layer('Background')));
        }
        if (background.layer('Midground') !== undefined) throw new Error('midground');
      },
    ],
    [
      'a spawn returns one entry per sprite',
      () => {
        const sprites = Background.from(raw).spawn(new Random('bg'));

        if (sprites.length !== 2) throw new Error(String(sprites.length));
        if (sprites[0].sequence !== 'Debris') throw new Error('sequence');
        if (sprites[0].speed < 100 || sprites[0].speed > 200) throw new Error('speed');
      },
    ],
  ];
}

/**
 * Asserts the HUD reader.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function hudAssertions() {
  return [
    [
      'a layout is flattened into its overlays',
      () => {
        const hud = Hud.from({
          Overlays: [
            { __class__: 'CFrameOverlayTextOverlay', Name: 'Score', Text: '0' },
            { __class__: 'CFrameOverlayFrameOverlay', Name: 'Frame' },
          ],
        });

        if (hud.overlays.length !== 2) throw new Error(String(hud.overlays.length));
        if (hud.overlaysOf('text').length !== 1) throw new Error('text');
        if (hud.find('Frame')?.kind !== 'frame') throw new Error('find');
        if (hud.isEmpty) throw new Error('empty');
      },
    ],
    [
      'an empty layout has no overlay',
      () => {
        if (!Hud.from(undefined).isEmpty) throw new Error('undefined');
      },
    ],
  ];
}

/**
 * Asserts the mascot and the tutorial pages.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function mascotAssertions() {
  return [
    [
      'a clip is played by name',
      () => {
        const mascot = Mascot.from([
          { __class__: 'CMascotAnimationSimple', Name: 'Happy' },
          { __class__: 'CMascotAnimationIdle', Name: 'Idle' },
        ]);

        if (mascot.size !== 2) throw new Error(String(mascot.size));
        if (mascot.play('Happy')?.name !== 'Happy') throw new Error('play');
        if (mascot.get('Idle')?.loops !== true) throw new Error('idle loops');
        if (mascot.play('Nope') !== undefined) throw new Error('unknown');
      },
    ],
    [
      'a tutorial page reads its fields',
      () => {
        const tutorial = Tutorial.from({
          __class__: 'CTutorial',
          'Title Text': 'A Test Page',
          Text: 'Move the ball.',
          Art: 'Bricks/Test/Art',
        });

        if (tutorial.title !== 'A Test Page') throw new Error('title');
        if (tutorial.art !== 'Bricks/Test/Art') throw new Error('art');
      },
    ],
    [
      'a page is shown once',
      () => {
        const history = new TutorialHistory();

        if (!history.mark('a')) throw new Error('first');
        if (history.mark('a')) throw new Error('second');
        if (!history.has('a')) throw new Error('has');
      },
    ],
  ];
}

/**
 * Asserts the achievements.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function achievementAssertions() {
  const raw = {
    __class__: 'CAchievement',
    'Display Name': 'Test Achievement',
    Description: 'A fixture, not a real achievement.',
    'Is Clickable When Earned': 0,
    'Earned Image': 'Achievements/Test Achievement',
    'Un-Earned Image': 'Achievements/Large Locked',
    '360 Achievement ID': 11,
  };

  return [
    [
      'an achievement reads its file',
      () => {
        const achievement = Achievement.from(raw, 'Test Achievement');

        if (achievement.name !== 'Test Achievement') throw new Error('name');
        if (achievement.platformId !== 11) throw new Error('id');
        if (achievement.isClickable) throw new Error('clickable');
        if (!achievement.lockedImage.endsWith('Large Locked')) throw new Error('image');
      },
    ],
    [
      'the history tracks what was earned',
      () => {
        const history = new AchievementHistory();
        const achievement = Achievement.from(raw, 'Test Achievement');

        if (achievement.isEarned(history.earned)) throw new Error('earned early');
        if (!history.earn(achievement)) throw new Error('earn');
        if (history.earn(achievement)) throw new Error('earned twice');
        if (!achievement.isEarned(history.earned)) throw new Error('not earned');
        if (history.count([achievement]) !== 1) throw new Error('count');

        const empty = AchievementHistory.from({ 'Have Been Earned': { __class__: 'Array' } });
        if (empty.earned.size !== 0) throw new Error('empty history');

        const named = AchievementHistory.from({
          'Have Been Earned': { 'Has Been Earned': ['Achievements/Test Achievement'] },
        });
        if (!named.earned.has('Test Achievement')) throw new Error('named history');
      },
    ],
  ];
}

/**
 * Asserts the catalog and the game types.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function catalogAssertions() {
  const catalog = Catalog.from({
    header: { Success: '1' },
    entries: [
      { name: 'Alpha Pack', author: 'Ada', rounds: 20, rating: 4, downloads: 100 },
      { name: 'Beta Pack', author: 'Bob', rounds: 10, rating: 5, downloads: 300 },
    ],
  });

  return [
    [
      'the catalog is searched by name, author and description',
      () => {
        if (catalog.size !== 2) throw new Error('size');
        if (catalog.search('alpha').length !== 1) throw new Error('name');
        if (catalog.search('bob').length !== 1) throw new Error('author');
        if (catalog.search('').length !== 2) throw new Error('all');
      },
    ],
    [
      'the catalog sorts both ways',
      () => {
        if (catalog.sort('downloads', 'desc')[0].name !== 'Beta Pack') throw new Error('desc');
        if (catalog.sort('rounds')[0].name !== 'Beta Pack') throw new Error('asc');
      },
    ],
    [
      'a rating is clamped to five stars',
      () => {
        if (new Rating('a', 9).stars !== 5) throw new Error('clamp');
        if (new Rating('a', -1).stars !== 0) throw new Error('negative');
        if (new Rating('a', 3).toCSV() !== 'a,3') throw new Error('csv');
      },
    ],
    [
      'a game type and a suspended game read their nodes',
      () => {
        if (GameType.from({ 'Display Name': 'Arcade' }).name !== 'Arcade') throw new Error('type');
        if (GameType.from('GameTypes/Quest').name !== 'GameTypes/Quest') throw new Error('path');
        if (GameType.from({ 'Is Tutorial': 1 }).isTutorial !== true) throw new Error('tutorial');

        const game = SuspendedGame.from({ 'Round Set Name': 'Pack', 'Starting Round Number': 7 });

        if (game.round !== 7) throw new Error('round');
        if (!game.exists) throw new Error('exists');
        if (SuspendedGame.from(undefined).exists) throw new Error('empty');
      },
    ],
  ];
}

/**
 * Asserts the image pipeline.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function frameAssertions() {
  return [
    [
      'a proxy shares the source and records the chain',
      () => {
        const frame = Frame.solid(64, 32, 'brick.png');
        const moved = frame.offset(10, 20).rotate(45).opacity(0.5);

        if (moved.width !== 64) throw new Error('width');
        if (moved.source !== 'brick.png') throw new Error('source');
        if (moved.depth !== 3) throw new Error(String(moved.depth));
        if (moved.root !== frame) throw new Error('root');
        if (!moved.isProxy || frame.isProxy) throw new Error('isProxy');
      },
    ],
    [
      'only the last scale changes the size',
      () => {
        const frame = Frame.solid(10, 10).scale(2).scale(3);
        const size = frame.size;

        if (size.width !== 60 || size.height !== 60) throw new Error(JSON.stringify(size));
      },
    ],
    [
      'the chain resolves to something a renderer can read',
      () => {
        const resolved = Frame.solid(8, 8, 'a.png').offset(1, 2).rotate(90).resolve();

        if (resolved.chain.join() !== 'offset,rotate') throw new Error(resolved.chain.join());
        if (resolved.source !== 'a.png') throw new Error('source');
      },
    ],
    [
      'a palette reads its colours',
      () => {
        const palette = Palette.from({
          Colors: [
            [1, 2, 3],
            [4, 5, 6],
          ],
        });

        if (palette.size !== 2) throw new Error(String(palette.size));
        if (palette.at(1).join() !== '4,5,6') throw new Error('at');
        if (Palette.from(undefined).size !== 0) throw new Error('empty');
      },
    ],
    [
      'a nine-patch has nine slices',
      () => {
        const border = SkinBorder.from({ Size: 8, Source: 'skin.png' });
        const slices = border.slices(100, 50);

        if (slices.length !== 9) throw new Error(String(slices.length));
        if (slices[8].x !== 92) throw new Error(String(slices[8].x));
        if (SkinBorder.from(undefined).slices(10, 10).length !== 0) throw new Error('empty');
      },
    ],
  ];
}

/**
 * Asserts the editor document.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function editorAssertions() {
  /**
   * Builds a round with three bricks.
   *
   * @returns {import('../src/data/BrickLayout.js').BrickLayout} The round.
   */
  const round = () =>
    new BrickLayout({
      __class__: 'CBrickLayout',
      Bricks: {
        __class__: 'Array',
        'Item Count': 3,
        Brick: [
          { __class__: 'CBrickNormal', Name: 'Wall', 'Brick Position': [0, 0], 'Style Sheet': 'a' },
          {
            __class__: 'CBrickNormal',
            Name: 'Wall',
            'Brick Position': [10, 0],
            'Style Sheet': 'a',
          },
          { __class__: 'CBrickCoin', Name: 'Coin', 'Brick Position': [20, 0], 'Style Sheet': 'b' },
        ],
      },
    });

  return [
    [
      'a selection measures its bounds',
      () => {
        const layout = round();
        const selection = new Selection(layout.bricks);

        if (selection.size !== 3) throw new Error('size');
        if (selection.bounds.width !== 20) throw new Error(String(selection.bounds.width));
        if (selection.center.x !== 10) throw new Error(String(selection.center.x));
        if (new Selection().isEmpty !== true) throw new Error('empty');
      },
    ],
    [
      'a move can be undone and redone',
      () => {
        const editor = new LevelBuilder(round());

        editor.selectByName('Wall');
        if (editor.moveBy(new Vector(0, 32)) !== 2) throw new Error('moved');

        if (editor.round.bricks[0].position.y !== 32) throw new Error('not moved');
        if (editor.undo() !== 'Move') throw new Error('undo');
        if (editor.round.bricks[0].position.y !== 0) throw new Error('not undone');

        editor.redo();
        if (editor.round.bricks[0].position.y !== 32) throw new Error('not redone');
      },
    ],
    [
      'deleting a selection can be undone',
      () => {
        const editor = new LevelBuilder(round());

        editor.selectByStyle('a');
        if (editor.deleteSelection() !== 2) throw new Error('deleted');
        if (editor.round.bricks.length !== 1) throw new Error('not deleted');

        editor.undo();
        if (editor.round.bricks.length !== 3) throw new Error('not restored');
      },
    ],
    [
      'renaming the selection can be undone',
      () => {
        const editor = new LevelBuilder(round());

        editor.selectByStyle('a');
        editor.rename('Brick');

        if (editor.round.bricks[0].name !== 'Brick') throw new Error('not renamed');

        editor.undo();
        if (editor.round.bricks[0].name !== 'Wall') throw new Error('not restored');
      },
    ],
    [
      'the undo stack is bounded',
      () => {
        const editor = new LevelBuilder(round());

        editor.limit = 2;
        editor.selectByName('Wall');

        for (let index = 0; index < 5; index += 1) editor.moveBy(new Vector(1, 0));

        if (editor.undoDepth !== 2) throw new Error(String(editor.undoDepth));
      },
    ],
    [
      'the scrapbook keeps a group',
      () => {
        const layout = round();
        const book = new ScrapBook();

        if (book.save('walls', layout.bricks) !== 3) throw new Error('save');
        if (book.load('walls').length !== 3) throw new Error('load');
        if (book.names.join() !== 'walls') throw new Error('names');
        if (book.load('nope').length !== 0) throw new Error('missing');
      },
    ],
    [
      'the editor can add, clone, rotate and validate bricks',
      () => {
        const layout = round();
        const editor = new LevelBuilder(layout);

        editor.selectByName('Wall');
        if (editor.rotateBy(45) !== 2) throw new Error('rotate');
        if (layout.bricks[0].raw.Rotate !== 45) throw new Error('rotation');
        if (editor.scaleBy(2) !== 2) throw new Error('scale');
        if (layout.bricks[0].raw['Scale X'] !== 2) throw new Error('scale X');
        if (editor.cloneSelection().length !== 2) throw new Error('clone');
        if (layout.bricks.length !== 5) throw new Error('clone count');
        if (editor.validate().length !== 0) throw new Error(editor.validate().join());
      },
    ],
  ];
}

/**
 * Asserts the brick style reader.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function brickStyleAssertions() {
  const raw = {
    __class__: 'CBrickStyleSheetCoin',
    Name: 'Test Coin',
    Description: 'Worth points.',
    Score: 250,
    'Hit Tutorial': 'Brick Style Sheets/Test/First Coin',
    'Collision Poly': [-10, -9, 9, -9, 9, 8, -10, 8],
  };

  return [
    [
      'a style reads its document',
      () => {
        const style = BrickStyle.from(raw, 'Test/Coin');

        if (style.type !== 'CBrickStyleSheetCoin') throw new Error('type');
        if (style.name !== 'Test Coin') throw new Error('name');
        if (style.score !== 250) throw new Error('score');
        if (style.isNone) throw new Error('isNone');
        if (style.tutorial === '') throw new Error('tutorial');
      },
    ],
    [
      'the collision polygon is paired up',
      () => {
        const points = BrickStyle.from(raw).collision;

        if (points.length !== 4) throw new Error(String(points.length));
        if (points[0].join() !== '-10,-9') throw new Error(points[0].join());
      },
    ],
    [
      'the empty style says so',
      () => {
        if (!BrickStyle.from({ Name: '!None' }, '!None').isNone) throw new Error('isNone');
        if (!BrickStyle.from(undefined).isNone) throw new Error('undefined');
      },
    ],
    [
      'a style exposes its gameplay fields',
      () => {
        const style = BrickStyle.from(
          {
            ...raw,
            Multiplier: 2,
            Sound: 'Special Bricks/Ball Accelerator',
            'Particle Gen To Give To Ball': 'Effects/Particle Generators/Balls/Rail Ball Small',
            'Activation Particle Gen': 'Effects/Particle Generators/Bricks/Normal Brick Break',
            'Explosion X Radius': 80,
            'Explosion Y Radius': 60,
            'Explosion Delay': 0.25,
            'Change X Radius': 75,
            'Change Y Radius': 65,
            'Number of Balls to Generate': 5,
            'Generate Sound': 'Special Bricks/Free Player Ball',
          },
          'Test/Exploder',
        );

        if (style.multiplier !== 2) throw new Error('multiplier');
        if (style.sound !== 'Special Bricks/Ball Accelerator') throw new Error('sound');
        if (!style.particle.includes('Rail Ball')) throw new Error('particle');
        if (!style.activationParticle.includes('Normal Brick Break')) {
          throw new Error('activationParticle');
        }
        if (style.explosionX !== 80 || style.explosionY !== 60) throw new Error('explosion');
        if (style.explosionDelay !== 0.25) throw new Error('explosionDelay');
        if (style.changeX !== 75 || style.changeY !== 65) throw new Error('changeArea');
        if (style.ballsToGenerate !== 5) throw new Error('ballsToGenerate');
        if (style.generateSound !== 'Special Bricks/Free Player Ball') {
          throw new Error('generateSound');
        }
      },
    ],
  ];
}

/**
 * Asserts the difficulty table.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function difficultyAssertions() {
  return [
    [
      'the table has the five settings, easiest first',
      () => {
        if (LEVELS.length !== 5) throw new Error(String(LEVELS.length));
        if (LEVELS[0].name !== 'Kids') throw new Error(LEVELS[0].name);
        if (LEVELS[4].name !== 'Insane') throw new Error(LEVELS[4].name);
      },
    ],
    [
      'only the top three pay a bonus',
      () => {
        const bonus = LEVELS.map((level) => level.bonus);

        if (bonus.join() !== '0,0,0.1,0.2,0.3') throw new Error(bonus.join());
      },
    ],
    [
      'a setting is read by id and by name',
      () => {
        if (Difficulty.from(3).name !== 'Hard') throw new Error('id');
        if (Difficulty.named('insane').name !== 'Insane') throw new Error('name');
        if (Difficulty.from(2).name !== 'Medium') throw new Error('medium');
      },
    ],
    [
      'an unknown setting falls back instead of throwing',
      () => {
        if (Difficulty.from(99).name !== DEFAULT_LEVEL.name) throw new Error('id');
        if (Difficulty.from(undefined).name !== DEFAULT_LEVEL.name) throw new Error('undefined');
        if (Difficulty.named('nope').name !== DEFAULT_LEVEL.name) throw new Error('name');
      },
    ],
    [
      'kids and easy break the streak',
      () => {
        if (!Difficulty.named('Kids').breaksStreak) throw new Error('Kids');
        if (!Difficulty.named('Easy').breaksStreak) throw new Error('Easy');
        if (Difficulty.named('Medium').breaksStreak) throw new Error('Medium');
        if (Difficulty.named('Insane').breaksStreak) throw new Error('Insane');
      },
    ],
    [
      'the bonus is applied to the score',
      () => {
        if (Difficulty.named('Insane').apply(1000) !== 1300) throw new Error('insane');
        if (Difficulty.named('Kids').apply(1000) !== 1000) throw new Error('kids');
        if (Difficulty.named('Medium').apply(1000) !== 1100) throw new Error('medium');
      },
    ],
    [
      'only Insane is Insane',
      () => {
        if (!Difficulty.named('Insane').isInsane) throw new Error('insane');
        if (Difficulty.named('Hard').isInsane) throw new Error('hard');
      },
    ],
  ];
}

/**
 * Asserts the campaign reader.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function questAssertions() {
  const raw = {
    __class__: 'CQuest',
    'Display Name': 'Test Campaign',
    Description: 'The campaign.',
    'Quest Image': 'Interface/Test/Quest',
    Planets: {
      __class__: 'Array',
      'Item Count': 2,
      Planet: [
        {
          __class__: 'CPlanetInfo',
          'Display Name': 'Test Station',
          'Round Set': 'Rounds/Test 1',
          'Unlock After Completing': 0,
          'Small Planet Image': 'Interface/Test Planet Small',
          Environments: {
            __class__: 'Array',
            Environment: ['Environments/Test Chamber/Test Chamber'],
          },
          Difficulty: 2,
        },
        {
          __class__: 'CPlanetInfo',
          'Display Name': 'Test Planet',
          'Round Set': 'Rounds/Test 2',
          'Unlock After Completing': 1,
          Difficulty: 3,
        },
      ],
    },
  };

  return [
    [
      'a quest reads its planets',
      () => {
        const quest = Quest.from(raw, 'Test Campaign');

        if (quest.name !== 'Test Campaign') throw new Error('name');
        if (quest.length !== 2) throw new Error(String(quest.length));
        if (quest.planets[1].name !== 'Test Planet') throw new Error('order');
      },
    ],
    [
      'a planet knows its round set',
      () => {
        const planet = Quest.from(raw).planets[0];

        if (planet.roundSet !== 'Rounds/Test 1') throw new Error(planet.roundSet);
        if (planet.difficulty !== 2) throw new Error('difficulty');
        if (planet.unlockAfter !== 0) throw new Error('unlock');
        if (planet.environments.join() !== 'Environments/Test Chamber/Test Chamber') {
          throw new Error('env');
        }
        if (!planet.image('small').endsWith('Test Planet Small')) throw new Error('image');
        if (planet.image('large') !== '') throw new Error('missing image');
      },
    ],
    [
      'a planet is found by round set',
      () => {
        const quest = Quest.from(raw);

        if (quest.planetFor('Rounds/Test 2')?.name !== 'Test Planet') throw new Error('found');
        if (quest.planetFor('Nope') !== undefined) throw new Error('phantom');
      },
    ],
    [
      'an empty quest has no planet',
      () => {
        if (Quest.from(undefined).length !== 0) throw new Error('undefined');
        if (new Planet().name !== '') throw new Error('planet');
      },
    ],
  ];
}

/**
 * Asserts that nothing in the model carries a table of game data.
 *
 * A `POWER_UPS`-shaped object is the bug this guards against: the dump is the
 * source of truth, so the class of a node decides what it is.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function noDataAssertions() {
  return [
    [
      'power-up lists accept both editor and shorthand shapes',
      () => {
        const layout = new BrickLayout({
          __class__: 'CBrickLayout',
          Bricks: {
            __class__: 'Array',
            Brick: {
              __class__: 'CBrickNormal',
              Name: 'A',
              'Brick Position': [0, 0],
              'Style Sheet': 'a',
            },
          },
        });

        layout.raw['Disallowed Power-Ups'] = { Disallowed: ['Bomb', 'Freeze'] };
        layout.raw['Automatic Power Ups'] = { Automatic: ['Fast'] };
        if (layout.disallowedPowerUps.join() !== 'Bomb,Freeze') throw new Error('object');
        if (layout.automaticPowerUps.join() !== 'Fast') throw new Error('automatic object');

        layout.raw['Disallowed Power-Ups'] = ['Bomb'];
        layout.raw['Automatic Power Ups'] = 'Fast';
        if (layout.disallowedPowerUps.join() !== 'Bomb') throw new Error('array');
        if (layout.automaticPowerUps.join() !== 'Fast') throw new Error('automatic string');
      },
    ],
    [
      'a brick is recognised by its shape, not by a class list',
      () => {
        const brick = { __class__: 'CBrickDoFuturo', 'Brick Position': [0, 0], 'Style Sheet': 'x' };

        if (!isBrick(brick)) throw new Error('a class the table never heard of is a brick');
        if (isBrick({ __class__: 'CBrickNormal' })) throw new Error('a brick needs a position');
      },
    ],
    [
      'the overlay kind comes from the class name',
      () => {
        const cases = [
          ['CFrameOverlayTextOverlay', 'text'],
          ['CFrameOverlayFrameOverlay', 'frame'],
          ['CWidgetFrameOverlayOverlay', 'widget'],
          ['CFrameOverlayJButtonOverlay', 'jbutton'],
        ];

        for (const [name, expected] of cases) {
          if (overlayKind(name) !== expected) throw new Error(`${name} -> ${overlayKind(name)}`);
        }
      },
    ],
  ];
}

/**
 * Asserts the model against the real game data, when it is available.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function retailAssertions() {
  const file =
    'extracted/assets/Resources/Rounds/Planets STANDARD Pack/1 Main 1 Ricochet Station.RicochetI';

  return [
    [
      'the retail campaign loads and survives a round-trip',
      () => {
        if (!existsSync(file)) return;

        const json = ricochetToJson(readFileSync(file), 'test');
        const pack = new LevelPack(json);

        if (pack.length === 0) throw new Error('no rounds');
        if (pack.rounds[0].bricks.length === 0) throw new Error('no bricks');

        // A brick read from the file must survive a write untouched.
        const before = JSON.stringify(pack.toJSON());

        if (JSON.stringify(json) !== before) throw new Error('round-trip changed the tree');
      },
    ],
    [
      'the retail particle generators load',
      () => {
        const file =
          'extracted/assets/Resources/Effects/Particle Generators/poisonShipParticle.PGen';
        if (!existsSync(file)) return;

        const generator = ParticleGenerator.from(
          coerceTree(parseReflexiveObjectText(readFileSync(file, 'latin1'))),
          'poisonShipParticle',
        );

        if (generator.count !== 6) throw new Error(String(generator.count));
        if (generator.types.length === 0) throw new Error('no types');
        if (generator.spawn(new Random('p')).length !== 6) throw new Error('spawn');
      },
    ],
    [
      'the retail rank table loads',
      () => {
        const file = 'extracted/assets/Resources/Ranks/Ranks.Object.txt';
        if (!existsSync(file)) return;

        const progress = Progression.from(
          undefined,
          coerceTree(parseReflexiveObjectText(readFileSync(file, 'latin1'))),
        );

        if (progress.ranks.length !== 50) throw new Error(String(progress.ranks.length));
        if (progress.rankFor(0)?.name !== 'Trainee') throw new Error('first');

        const unlocks = progress.unlocked(1e9);
        if (unlocks.ships.length === 0) throw new Error('no ship unlocked');
        if (unlocks.balls.length === 0) throw new Error('no ball unlocked');
      },
    ],
    [
      'a round resolves its background through the dump',
      () => {
        if (!existsSync('dump/data/backgrounds.json')) return;

        const name = 'Environments/Space/Space';
        const raw = JSON.parse(
          readFileSync(`dump/data/backgrounds/${name}.Background.json`, 'utf8'),
        );
        const background = Background.from(raw);

        if (background.generators.length === 0) throw new Error('no generator');
        if (background.spawn(new Random('bg')).length === 0) throw new Error('no sprite');
      },
    ],
    [
      'the retail power-ups are read from the dump',
      () => {
        const dir = 'dump/data/powerups';
        if (!existsSync(dir)) return;

        const catalogue = PowerUpCatalogue.from(
          readdirSync(dir)
            .filter((name) => name.endsWith('.json'))
            .map((name) => [name, JSON.parse(readFileSync(`${dir}/${name}`, 'utf8'))]),
        );

        if (catalogue.size < 20) throw new Error(String(catalogue.size));

        for (const powerUp of catalogue.all) {
          if (powerUp.kind === 'none') continue;
          if (powerUp.weight < 0) throw new Error(`${powerUp.name} has a negative weight`);

          // Every power-up with accessory needs say what it fires.
          if (powerUp.kind === 'ship' && powerUp.shot === undefined) {
            throw new Error(`${powerUp.name} mounts a weapon that fires nothing`);
          }
        }
      },
    ],
    [
      'every round names a music picker',
      () => {
        if (!existsSync(file)) return;

        for (const { round } of new LevelPack(ricochetToJson(readFileSync(file), 'test'))) {
          const picker = MusicPicker.from(round.raw['Music To Play']);
          if (!['default', 'choose', 'none'].includes(picker.mode)) {
            throw new Error(`${round.name}: ${picker.mode}`);
          }
        }
      },
    ],
    [
      'every round of the campaign can be walked',
      () => {
        if (!existsSync(file)) return;

        const pack = new LevelPack(ricochetToJson(readFileSync(file), 'test'));
        let bricks = 0;

        for (const { round } of pack) {
          bricks += round.bricks.length;
          void round.requiredBricks;
        }

        if (bricks === 0) throw new Error('no bricks');
      },
    ],
  ];
}

/**
 * Runs the check.
 *
 * @returns {Promise<{ title: string, passed: number, failed: number, elapsed: number }>}
 *   The result of the run.
 */
export async function run() {
  const started = performance.now();
  printSection('game', 'the level model in src/data');

  const assertions = [
    ...vectorAssertions(),
    ...brickAssertions(),
    ...layoutAssertions(),
    ...pluginAssertions(),
    ...scriptAssertions(),
    ...updateAssertions(),
    ...completenessAssertions(),
    ...expressionAssertions(),
    ...randomAssertions(),
    ...powerUpAssertions(),
    ...lotteryAssertions(),
    ...shipAssertions(),
    ...animationAssertions(),
    ...sceneryAssertions(),
    ...particleAssertions(),
    ...musicAssertions(),
    ...progressionAssertions(),
    ...saveAssertions(),
    ...audioAssertions(),
    ...backgroundAssertions(),
    ...hudAssertions(),
    ...mascotAssertions(),
    ...achievementAssertions(),
    ...catalogAssertions(),
    ...frameAssertions(),
    ...brickStyleAssertions(),
    ...questAssertions(),
    ...difficultyAssertions(),
    ...noDataAssertions(),
    ...editorAssertions(),
    ...retailAssertions(),
  ];

  let passed = 0;
  let failed = 0;

  for (const [label, assertion] of assertions) {
    try {
      assertion();
      passed += 1;
    } catch (error) {
      failed += 1;
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${label}: ${error.message}`)}`);
    }
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'game', passed, failed, elapsed };
}

// Allow running this file directly (`node test/game.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
