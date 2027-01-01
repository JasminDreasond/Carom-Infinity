#!/usr/bin/env node
/**
 * Exercises the loader in `src/api/`.
 *
 * The loader has one job: make a `dump/` folder and an `r-dump.dat` archive
 * indistinguishable to the rest of the project. The check is therefore built
 * around the same fixture written both ways, so a source that drifts from the
 * other is caught here and not by whoever loads a real archive.
 *
 * The retail assertions at the end run only when `dump/` is on disk.
 *
 * @module test/api
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CatalogService, getDefaultCatalogUrl, setDefaultCatalogUrl } from '../src/api/Catalog.js';
import { Dump, MANIFESTS } from '../src/api/Dump.js';
import { Game, load } from '../src/api/index.js';
import { Ball, BallCatalogue } from '../src/data/Ball.js';
import { Profile } from '../src/api/Profile.js';
import { Party } from '../src/api/Party.js';
import { Selectable, Selectables } from '../src/api/Selectable.js';
import { Statistics } from '../src/api/Statistics.js';
import { Story } from '../src/api/Story.js';
import { Quest } from '../src/data/Quest.js';
import { countRings, Rings } from '../src/api/Rings.js';
import { DEFAULTS, Settings } from '../src/api/Settings.js';
import { Simulation } from '../src/api/Simulation.js';
import { TrophyRoom } from '../src/api/TrophyRoom.js';
import { ArchiveSource, FolderSource, joinPath, openSource } from '../src/api/source.js';
import { BrickLayout } from '../src/data/BrickLayout.js';
import {
  API_HELPERS,
  API_NAMES,
  API_VALIDATORS,
  buildApiFixtures,
  checkDataConnection,
  checkCommunityLevels,
  checkHashCoverage,
  checkLevels,
} from './lib/api.mjs';
import { existsSync } from 'node:fs';
import { Report, reportOptions } from './lib/registry.mjs';
import { c, glyph, printField, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/**
 * Builds the smallest dump the loader accepts.
 *
 * @returns {Record<string, string>} File name to contents.
 */
function fixture() {
  const level = {
    __class__: 'CRoundSetUserMade',
    Author: 'Test',
    Description: 'Fixture',
    'Round List': {
      __class__: 'Array',
      Round: {
        __class__: 'CBrickLayout',
        'Display Name': 'Only Round',
        Bricks: {
          __class__: 'Array',
          'Item Count': 2,
          Brick: [
            {
              __class__: 'CBrickNormal',
              Name: 'Wall',
              'Brick Position': [400, 200],
              'Style Sheet': 'Test/Wall',
              'Scale X': 1,
              'Scale Y': 1,
              Rotate: 0,
              Tint: [255, 255, 255],
            },
            {
              __class__: 'CBrickCoin',
              Name: 'Coin',
              'Brick Position': [200, 150],
              'Style Sheet': 'Test/Coin',
              'Scale X': 1,
              'Scale Y': 1,
              Rotate: 0,
              Tint: [255, 255, 255],
            },
          ],
        },
      },
    },
  };

  return {
    'data/levels.json': JSON.stringify({ 'Packs/One': 'Packs/One.RicochetI.json' }),
    'data/levels/Packs/One.RicochetI.json': JSON.stringify(level),
    'data/levels/_packs.json': JSON.stringify([{ key: 'Packs/One', roundCount: 1 }]),
    'data/levels/_quests.json': JSON.stringify({}),
    'data/brick_styles.json': JSON.stringify({ 'Test/Wall': 'Test/Wall.BrickStyleSheet.json' }),
    'data/brick_styles/Test/Wall.BrickStyleSheet.json': JSON.stringify({
      __class__: 'CBrickStyleSheet',
    }),
    'data/sprites.json': JSON.stringify({ 'Test/Wall': 'Test/Wall.Sequence.json' }),
    'data/sprites/Test/Wall.Sequence.json': JSON.stringify({ metadata: {} }),
    'data/audio.json': JSON.stringify({ 'Music/Test': 'Music/Test.ogg.json' }),
    'data/audio/Music/Test.ogg.json': JSON.stringify({ url: 'assets/music/Test.ogg' }),
    'hash.json': JSON.stringify({ algorithm: 'sha256', count: 1, files: [] }),
    'assets/music/Test.ogg': 'OggS',
    'assets/sprites/Test/Wall.png': 'PNG',
    'assets/audio/Music/Test.ogg': 'OggS',
  };
}

/**
 * Writes the fixture into a folder.
 *
 * @param {string} root Folder to write into.
 * @param {Record<string, string>} files File name to contents.
 * @returns {string} The folder.
 */
function writeTree(root, files) {
  for (const [path, contents] of Object.entries(files)) {
    const full = join(root, ...path.split('/'));
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, contents);
  }

  return root;
}

/**
 * Packs the fixture into a stored-only ZIP, which is what `r-dump.dat` is.
 *
 * @param {Record<string, string>} files File name to contents.
 * @returns {Buffer} The archive.
 */
function zip(files) {
  /** @type {Buffer[]} */
  const locals = [];
  /** @type {Buffer[]} */
  const directory = [];
  let offset = 0;

  for (const [name, contents] of Object.entries(files)) {
    const data = Buffer.from(contents);
    const name_ = Buffer.from(name);

    const local = Buffer.alloc(30 + name_.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(0, 22);
    local.writeUInt16LE(name_.length, 26);
    name_.copy(local, 30);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0, 10);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(name_.length, 28);
    header.writeUInt32LE(offset, 42);

    directory.push(Buffer.concat([header, name_]));
    locals.push(local, data);
    offset += local.length + data.length;
  }

  const body = Buffer.concat(locals);
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);

  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(body.length, 16);

  return Buffer.concat([body, index, end]);
}

/**
 * Asserts the path helpers.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function pathAssertions() {
  return [
    [
      'joinPath uses forward slashes',
      () => {
        if (joinPath('a', 'b/c', 'd.json') !== 'a/b/c/d.json') throw new Error(joinPath('a', 'b'));
        if (joinPath('', 'a') !== 'a') throw new Error('empty');
      },
    ],
  ];
}

/**
 * Asserts the loader against both sources.
 *
 * @param {FolderSource} directory Folder the fixture was written to.
 * @param {ArchiveSource} archive Archive the fixture was packed into.
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function sourceAssertions(directory, archive) {
  return [
    [
      'a folder source lists what it holds',
      async () => {
        const files = await directory.list('data');

        if (files.length === 0) throw new Error('nothing listed');
        if (!files.every((file) => file.size >= 0)) throw new Error('size');
      },
    ],
    [
      'an archive source lists what it holds',
      async () => {
        const files = await archive.list('data');

        if (files.length === 0) throw new Error('nothing listed');
      },
    ],
    [
      'both sources read the same bytes',
      async () => {
        const path = 'data/levels.json';
        const fromFolder = await directory.read(path);
        const fromArchive = await archive.read(path);

        if (fromFolder.toString() !== fromArchive.toString()) throw new Error('diverged');
      },
    ],
    [
      'a missing file is an error on both',
      async () => {
        for (const source of [directory, archive]) {
          let thrown = null;

          try {
            await source.read('data/nope.json');
          } catch (error) {
            thrown = error;
          }

          if (thrown === null) throw new Error(source.constructor.name);
        }
      },
    ],
    [
      'has() and size() agree with read()',
      async () => {
        for (const source of [directory, archive]) {
          if (!(await source.has('data/levels.json'))) throw new Error('has');
          if (await source.has('data/nope.json')) throw new Error('phantom');
          if ((await source.size('data/levels.json')) <= 0) throw new Error('size');
          if ((await source.size('data/nope.json')) !== -1) throw new Error('missing size');
        }
      },
    ],
    [
      'the archive reports itself as one',
      () => {
        if (!archive.isArchive) throw new Error('archive');
        if (directory.isArchive) throw new Error('directory');
      },
    ],
    [
      'openSource detects the shape',
      async () => {
        const opened = await openSource(directory.root);

        if (opened.isArchive) throw new Error('folder read as archive');
        await opened.close();
      },
    ],
    [
      'openSource rejects a missing path',
      async () => {
        let thrown = null;

        try {
          await openSource('/nope/does/not/exist');
        } catch (error) {
          thrown = error;
        }

        if (thrown === null) throw new Error('opened a missing path');
      },
    ],
  ];
}

/**
 * Asserts the `Dump` model.
 *
 * @param {Dump} dump Dump to read.
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function dumpAssertions(dump) {
  return [
    [
      'a manifest is read once and cached',
      async () => {
        const first = await dump.index('levels');
        const second = await dump.index('levels');

        if (first !== second) throw new Error('not cached');
      },
    ],
    [
      'the level index hides the bookkeeping keys',
      async () => {
        const keys = await dump.keys('levels');

        if (keys.includes('_packs')) throw new Error('_packs leaked');
        if (keys.includes('_quests')) throw new Error('_quests leaked');
        if (!keys.includes('Packs/One')) throw new Error(keys.join());
      },
    ],
    [
      'an entry is parsed on demand',
      async () => {
        const pack = await dump.entry('levels', 'Packs/One');

        if (pack.__class__ !== 'CRoundSetUserMade') throw new Error('class');
        if (pack['Round List'].Round['Display Name'] !== 'Only Round') throw new Error('round');
      },
    ],
    [
      'an unknown key is an error',
      async () => {
        let thrown = null;

        try {
          await dump.entry('levels', 'Nope');
        } catch (error) {
          thrown = error;
        }

        if (thrown === null) throw new Error('read a phantom entry');
      },
    ],
    [
      'an unknown manifest is an error',
      async () => {
        let thrown = null;

        try {
          await dump.index('nope');
        } catch (error) {
          thrown = error;
        }

        if (thrown === null) throw new Error('read a phantom manifest');
      },
    ],
    [
      'the packs and the quests are read',
      async () => {
        if ((await dump.packs()).length !== 1) throw new Error('packs');
        if (Object.keys(await dump.quests()).length !== 0) throw new Error('quests');
      },
    ],
    [
      'an asset is read through its manifest',
      async () => {
        const png = await dump.sprite('Test/Wall');

        if (png.toString() !== 'PNG') throw new Error(png.toString());
      },
    ],
    [
      'the hash manifest is readable',
      async () => {
        const hash = await dump.hash();

        if (hash.algorithm !== 'sha256') throw new Error('algorithm');
      },
    ],
    [
      'stats count every manifest',
      async () => {
        const stats = await dump.stats();

        for (const name of Object.keys(MANIFESTS)) {
          if (typeof stats[name] !== 'number') throw new Error(name);
        }
      },
    ],
  ];
}

/**
 * Asserts the game model on top of the loader.
 *
 * @param {Game} game Game to read.
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function gameAssertions(game) {
  return [
    [
      'a pack is built from the dump',
      async () => {
        const pack = await game.pack('Packs/One');

        if (pack.length !== 1) throw new Error(String(pack.length));
        if (pack.rounds[0].name !== 'Only Round') throw new Error('round');
      },
    ],
    [
      'a pack is only built once',
      async () => {
        if ((await game.pack('Packs/One')) !== (await game.pack('Packs/One'))) {
          throw new Error('rebuilt');
        }
      },
    ],
    [
      'a campaign resolves to its packs',
      async () => {
        const quests = await game.quests();
        const [quest] = [...quests.values()];

        if (quest === undefined) return;
        if (quest.length === 0) throw new Error('no planets');

        const planet = quest.planets[0];
        const pack = await game.packOf(planet);

        if (pack.length === 0) throw new Error('empty pack');
      },
    ],
    [
      'a document can be read without a model',
      async () => {
        const keys = await game.keys('brickStyles');

        if (keys.length === 0) return;

        const style = await game.brickStyle(keys[0]);

        if (style.key !== keys[0]) throw new Error(style.key);
      },
    ],
    [
      'the campaign is the pack summary',
      async () => {
        const campaign = await game.campaign();

        if (campaign.length !== 1) throw new Error(String(campaign.length));
      },
    ],
  ];
}

/**
 * Asserts the profile reader.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function profileAssertions() {
  const raw = {
    __class__: 'CStats',
    Players: {
      __class__: 'Array',
      Player: {
        __class__: 'CPlayerStats',
        Name: 'Tester',
        'Experience Points': 535,
        'Ship Art': 'Player Ship/Scout',
        'Ball Art': 'Ball/Test Ball',
        Difficulty: 3,
        'Stats For Round Sets': {
          __class__: 'Array',
          'Round Set': [
            {
              __class__: 'CPlayerStatsForRoundSet',
              'Round Set Name': 'Pack/One',
              'Which Rings Found Each Round': {
                __class__: 'Array',
                'Which Rings Found': [62, 38],
              },
            },
          ],
        },
      },
    },
  };

  return [
    [
      'a profile reads its player',
      () => {
        const profile = Profile.from(raw);

        if (!profile.exists) throw new Error('exists');
        if (profile.name !== 'Tester') throw new Error(profile.name);
        if (profile.experience !== 535) throw new Error('experience');
        if (profile.difficulty.name !== 'Hard') throw new Error(profile.difficulty.name);
        if (profile.ship !== 'Player Ship/Scout') throw new Error('ship');
      },
    ],
    [
      'a missing profile is blank, not an error',
      () => {
        const profile = Profile.from(undefined);

        if (profile.exists) throw new Error('exists');
        if (profile.experience !== 0) throw new Error('experience');
        if (profile.roundSets.size !== 0) throw new Error('round sets');
      },
    ],
    [
      'the rings are a bitmask, not a count',
      () => {
        if (countRings(0) !== 0) throw new Error('0');
        if (countRings(62) !== 5) throw new Error('62');
        if (countRings(38) !== 3) throw new Error('38');
      },
    ],
    [
      'the collection is read from the profile',
      () => {
        const rings = Rings.from(Profile.from(raw).roundSets);

        if (rings.rounds.length !== 2) throw new Error(String(rings.rounds.length));
        if (rings.total !== 8) throw new Error(String(rings.total));
        if (rings.perRound !== 5) throw new Error(`perRound = ${rings.perRound}`);
        if (rings.available !== 10) throw new Error(`available = ${rings.available}`);
        if (rings.forRoundSet('Pack/One').found !== 8) throw new Error('pack');
        if (rings.incomplete.length !== 1) throw new Error('incomplete');
      },
    ],
    [
      'a save can switch, create, rename and delete players',
      () => {
        const profile = Profile.from(JSON.parse(JSON.stringify(raw)));

        if (profile.playerCount !== 1) throw new Error('initial player count');
        if (profile.name !== 'Tester') throw new Error('initial name');

        profile.createPlayer('Second');
        if (profile.playerCount !== 2) throw new Error('createPlayer');
        if (profile.name !== 'Second') throw new Error('new player is not selected');

        if (!profile.selectPlayer(0) || profile.name !== 'Tester') {
          throw new Error('selectPlayer');
        }

        if (!profile.renamePlayer(1, 'Renamed')) throw new Error('renamePlayer');
        if (profile.players[1].Name !== 'Renamed') throw new Error('renamed player');

        if (!profile.deletePlayer(0)) throw new Error('deletePlayer');
        if (profile.playerCount !== 1 || profile.name !== 'Renamed') {
          throw new Error('deletePlayer did not keep a valid current player');
        }

        if (!profile.deletePlayer(0) || profile.exists || profile.playerCount !== 0) {
          throw new Error('last player was not removed');
        }
      },
    ],
    [
      'resetting a player returns it to a new save and keeps the name',
      () => {
        const profile = Profile.from(JSON.parse(JSON.stringify(raw)));

        profile.experience = 999;
        profile.ship = 'Player Ship/Selectable Player Ships/BKR2 Ship';
        profile.ball = 'Ball/Selectable Player Balls/Smiley';
        profile.createPlayer('Second');
        profile.selectPlayer(0);

        if (!profile.resetPlayer()) throw new Error('resetPlayer returned false');
        if (profile.name !== 'Tester') throw new Error('name changed');
        if (profile.experience !== 0) throw new Error('experience was not reset');
        if (!profile.ship.endsWith('Purple and Yellow Player Ship')) throw new Error('ship');
        if (!profile.ball.endsWith('/Ball')) throw new Error('ball');
        if (profile.playerCount !== 2) throw new Error('reset removed another profile');
      },
    ],
    [
      'an empty collection does not divide by zero',
      () => {
        if (new Rings().percent !== 0) throw new Error('percent');
        if (new Rings().total !== 0) throw new Error('total');
      },
    ],
  ];
}

/**
 * Asserts the settings and the trophy room.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function settingsAssertions() {
  return [
    [
      'a setting falls back to its default',
      async () => {
        const settings = await Settings.open();

        if (settings.get('music') !== DEFAULTS.music) throw new Error('default');
        if (settings.get('nope', 7) !== 7) throw new Error('fallback');
        if (settings.save() !== false) throw new Error('wrote without a path');
      },
    ],
    [
      'a setting can be set and reset',
      async () => {
        const settings = await Settings.open();

        settings.set('music', 0.1);
        if (settings.get('music') !== 0.1) throw new Error('set');
        if (!settings.reset('music')) throw new Error('reset');
        if (settings.get('music') !== DEFAULTS.music) throw new Error('not reset');
      },
    ],
    [
      'the trophy room splits what was earned',
      () => {
        const room = TrophyRoom.build(
          [
            { name: 'A', isEarned: () => false },
            { name: 'B', isEarned: () => false },
          ],
          ['A'],
        );

        if (room.size !== 2) throw new Error('size');
        if (room.earned.length !== 1) throw new Error('earned');
        if (room.locked.length !== 1) throw new Error('locked');
        if (Math.abs(room.percent - 0.5) > 1e-9) throw new Error('percent');
        if (room.get('B')?.earned !== false) throw new Error('get');
      },
    ],
    [
      'an empty trophy room is not a division by zero',
      () => {
        if (new TrophyRoom().percent !== 0) throw new Error('percent');
      },
    ],
  ];
}

/**
 * Asserts the balls and the two selectable lists.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function selectableAssertions() {
  const ranks = [
    { name: 'Trainee', experience: 0 },
    { name: 'Cadet', experience: 6, ship: 'Player Ship/Scout' },
    { name: 'Ensign', experience: 11, ball: 'Ball/Test Ball' },
    { name: 'Pilot', experience: 20, ship: 'Player Ship/Cruiser' },
  ];

  return [
    [
      'a ball is read from the sprite manifest',
      () => {
        const ball = Ball.from('Ball/Selectable Player Balls/Test Ball');

        if (ball?.name !== 'Test Ball') throw new Error('name');
        if (ball.path !== 'Ball/Selectable Player Balls/Test Ball') throw new Error('path');
        if (Ball.from('Ball/Other') !== undefined) throw new Error('stranger');
      },
    ],
    [
      'the catalogue keeps the balls it was given',
      () => {
        const catalogue = new BallCatalogue([new Ball('B'), new Ball('A'), new Ball('B')]);

        if (catalogue.size !== 2) throw new Error(String(catalogue.size));
        if (catalogue.all[0].name !== 'A') throw new Error('order');
      },
    ],
    [
      'a list is built from the rank table',
      () => {
        const ships = Selectable.fromRanks('ship', ranks, 'ship');

        if (ships.size !== 2) throw new Error(String(ships.size));
        if (ships.available.length !== 0) throw new Error('unlocked too early');

        ships.unlockAt(6);

        if (ships.available.length !== 1) throw new Error(String(ships.available.length));
        if (ships.locked[0].name !== 'Cruiser') throw new Error('locked');
      },
    ],
    [
      'the starter is not in the table but is still selectable',
      () => {
        const ships = Selectable.fromRanks('ship', ranks, 'ship', 'Player Ship/Prototype');

        ships.unlockAt(0);

        if (ships.starter?.name !== 'Prototype') throw new Error('starter');
        if (!ships.starter.unlocked) throw new Error('locked');
        if (ships.selected?.name !== 'Prototype') throw new Error('selected');
      },
    ],
    [
      'a locked option cannot be picked',
      () => {
        const ships = Selectable.fromRanks('ship', ranks, 'ship');

        ships.unlockAt(0);

        if (ships.select('Scout') !== undefined) throw new Error('picked a locked ship');
        if (ships.select('Nope') !== undefined) throw new Error('picked a stranger');

        ships.unlockAt(20);

        if (ships.select('Scout')?.name !== 'Scout') throw new Error('did not pick');
      },
    ],
    [
      'both lists come out of the profile',
      () => {
        const lists = Selectables.build(
          ranks,
          { ship: 'Player Ship/Scout', ball: 'Ball/Test Ball' },
          new Map(),
        );

        lists.unlockAt(11);

        if (lists.ships.selected?.name !== 'Scout') throw new Error('ship');
        if (lists.balls.selected?.name !== 'Test Ball') throw new Error('ball');
        if (lists.ships.available.length !== 1) throw new Error('ships');
        if (lists.balls.available.length !== 1) throw new Error('balls');
      },
    ],
    [
      'the starter stays marked after picking a ranked ship',
      () => {
        const lists = Selectables.build(
          ranks,
          { ship: 'Player Ship/Cruiser', ball: 'Ball/Test Ball' },
          {
            ships: ['Player Ship/Scout', 'Player Ship/Cruiser'],
            balls: ['Ball/Test Ball'],
            starter: { ship: 'Player Ship/Scout', ball: 'Ball/Test Ball' },
          },
        );

        lists.unlockAt(0);

        if (lists.ships.starter?.name !== 'Scout') throw new Error('ship starter');
        if (lists.balls.starter?.name !== 'Test Ball') throw new Error('ball starter');
        if (lists.ships.selected?.name !== 'Cruiser') throw new Error('selected ship');
      },
    ],
    [
      'ranks unlock in experience order even when the table is out of order',
      () => {
        const ships = Selectable.fromRanks(
          'ship',
          [...ranks].reverse(),
          'ship',
          'Player Ship/Prototype',
        );

        ships.unlockAt(6);

        if (ships.available.map((option) => option.name).join() !== 'Prototype,Scout') {
          throw new Error(ships.available.map((option) => option.name).join());
        }
      },
    ],
  ];
}

/**
 * Asserts the statistics and the party.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function statisticsAssertions() {
  return [
    [
      'the counters drop the class name',
      () => {
        const stats = Statistics.from({
          __class__: 'CAchievementWorkVariables',
          'Bricks Broken': 804,
          'Rounds Won': 7,
          Nested: { __class__: 'Array' },
        });

        if (stats.size !== 2) throw new Error(String(stats.size));
        if (stats.get('Bricks Broken') !== 804) throw new Error('get');
        if (stats.get('Nope', 3) !== 3) throw new Error('fallback');
      },
    ],
    [
      'the counters rank highest first',
      () => {
        const stats = Statistics.from({ A: 1, B: 100, C: 50 });

        if (stats.ranking[0].name !== 'B') throw new Error('order');
        if (stats.ranking[2].name !== 'A') throw new Error('order');
      },
    ],
    [
      'an empty profile has no counters',
      () => {
        if (Statistics.from(undefined).size !== 0) throw new Error('undefined');
        if (Statistics.from(null).ranking.length !== 0) throw new Error('null');
      },
    ],
    [
      'a party keeps one score per player',
      () => {
        const party = new Party({ players: 3 });

        if (party.size !== 3) throw new Error('size');
        if (!party.isMultiplayer) throw new Error('multiplayer');

        party.add(100);
        party.next();
        party.add(250);
        party.next();
        party.add(50);

        if (party.scores.join() !== '100,250,50') throw new Error(party.scores.join());
        if (party.leader !== 1) throw new Error(String(party.leader));
        if (party.current !== 2) throw new Error(String(party.current));
      },
    ],
    [
      'a solo party has no leader',
      () => {
        const party = new Party({ players: 1 });

        party.add(10);

        if (party.isMultiplayer) throw new Error('multiplayer');
        if (party.leader !== 0) throw new Error(String(party.leader));
      },
    ],
    [
      'a tie has no leader',
      () => {
        const party = new Party({ players: 2 });

        party.add(10);
        party.next();
        party.add(10);

        if (party.leader !== undefined) throw new Error(String(party.leader));
      },
    ],
  ];
}

/**
 * Asserts the story progression.
 *
 * @returns {Array<[string, () => void]>} The assertions.
 */
function storyAssertions() {
  /**
   * Builds a campaign of four planets.
   *
   * @returns {Quest} The campaign.
   */
  const quest = () =>
    Quest.from({
      __class__: 'CQuest',
      'Display Name': 'Test',
      Planets: {
        __class__: 'Array',
        Planet: [
          {
            __class__: 'CPlanetInfo',
            'Display Name': 'One',
            'Round Set': 'P/1',
            'Unlock After Completing': 0,
          },
          {
            __class__: 'CPlanetInfo',
            'Display Name': 'Two',
            'Round Set': 'P/2',
            'Unlock After Completing': 1,
          },
          {
            __class__: 'CPlanetInfo',
            'Display Name': 'Three',
            'Round Set': 'P/3',
            'Unlock After Completing': 1,
          },
          {
            __class__: 'CPlanetInfo',
            'Display Name': 'Four',
            'Round Set': 'P/4',
            'Unlock After Completing': 3,
          },
        ],
      },
    });

  /**
   * Builds the progress callback the story asks for.
   *
   * @param {string[]} completed Round sets the player finished.
   * @returns {(roundSet: string) => { completed: boolean; rings: number; totalRings: number }} The callback.
   */
  const progress = (completed) => (roundSet) => ({
    completed: completed.includes(roundSet),
    rings: 0,
    totalRings: 0,
  });

  return [
    [
      'the first planet is always open',
      () => {
        const story = Story.from(quest(), progress([]));

        if (!story.planets[0].unlocked) throw new Error('locked');
        if (story.planets[1].unlocked) throw new Error('second opened early');
        if (story.available.length !== 1) throw new Error(String(story.available.length));
      },
    ],
    [
      'the unlock is a count, not an index',
      () => {
        const story = Story.from(quest(), progress(['P/1']));

        // Two and Three both ask for one planet, so both open together.
        if (!story.planets[1].unlocked) throw new Error('Two');
        if (!story.planets[2].unlocked) throw new Error('Three');
        if (story.planets[3].unlocked) throw new Error('Four');
      },
    ],
    [
      'finishing a planet advances the campaign',
      () => {
        const story = Story.from(quest(), progress(['P/1', 'P/2', 'P/3']));

        if (story.completed.length !== 3) throw new Error(String(story.completed.length));
        if (!story.planets[3].unlocked) throw new Error('Four');
        if (Math.abs(story.percent - 0.75) > 1e-9) throw new Error(String(story.percent));
      },
    ],
    [
      'the current planet is the first open one left',
      () => {
        const story = Story.from(quest(), progress(['P/1']));

        if (story.current?.planet.name !== 'Two') throw new Error(story.current?.planet.name);
      },
    ],
    [
      'a finished campaign has no current planet',
      () => {
        const story = Story.from(quest(), progress(['P/1', 'P/2', 'P/3', 'P/4']));

        if (story.current !== undefined) throw new Error(story.current.planet.name);
        if (story.percent !== 1) throw new Error(String(story.percent));
      },
    ],
    [
      'a campaign can be locked behind another one',
      () => {
        const story = Story.from(quest(), progress([]), {
          unlocked: false,
          requires: 'Ricochet Infinity',
        });

        if (story.unlocked) throw new Error('unlocked');
        if (story.requires !== 'Ricochet Infinity') throw new Error(String(story.requires));
      },
    ],
  ];
}

/**
 * Asserts the simulation.
 *
 * @param {Game} game Game to read.
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function simulationAssertions(game) {
  /**
   * Builds a round with the bricks the test needs.
   *
   * @returns {BrickLayout} The round.
   */
  const round = () =>
    new BrickLayout({
      __class__: 'CBrickLayout',
      Bricks: {
        __class__: 'Array',
        'Item Count': 2,
        Brick: [
          {
            __class__: 'CBrickNormal',
            Name: 'A',
            'Brick Position': [100, 100],
            'Style Sheet': 'x',
            'Scale X': 1,
            'Scale Y': 1,
          },
          {
            __class__: 'CBrickNormal',
            Name: 'B',
            'Brick Position': [300, 100],
            'Style Sheet': 'x',
            'Scale X': 1,
            'Scale Y': 1,
          },
        ],
      },
    });

  return [
    [
      'a simulation starts with every brick standing',
      async () => {
        const simulation = new Simulation(round(), { seed: 'a' });

        if (simulation.bricks.length !== 2) throw new Error(String(simulation.bricks.length));
        if (simulation.lives !== 3) throw new Error('lives');
        if (simulation.isFinished) throw new Error('finished');
      },
    ],
    [
      'the ball sits on the paddle until it is launched',
      async () => {
        const simulation = new Simulation(round(), { seed: 'b' });
        const before = simulation.balls[0].position.y;

        simulation.step(1 / 60);
        if (simulation.balls[0].position.y !== before) throw new Error('moved while stuck');
        if (!simulation.launch()) throw new Error('not launched');
        if (simulation.launch()) throw new Error('launched twice');
      },
    ],
    [
      'a launched ball moves up',
      async () => {
        const simulation = new Simulation(round(), { seed: 'c' });

        simulation.launch();
        const before = simulation.balls[0].position.y;

        simulation.step(1 / 60);

        if (simulation.balls[0].position.y >= before) throw new Error('did not move up');
      },
    ],
    [
      'the paddle is clamped to the board',
      async () => {
        const simulation = new Simulation(round(), { seed: 'd' });

        simulation.movePaddle(-1000);
        if (simulation.paddle < 0) throw new Error(String(simulation.paddle));

        simulation.movePaddle(10_000);
        if (simulation.paddle > 800) throw new Error(String(simulation.paddle));
      },
    ],
    [
      'the ball stays inside the board',
      async () => {
        const simulation = new Simulation(round(), { seed: 'e' });

        simulation.launch();

        for (let step = 0; step < 60 * 30; step += 1) {
          simulation.step(1 / 60);

          for (const ball of simulation.balls) {
            if (ball.position.x < 0 || ball.position.x > 800) {
              throw new Error(`x=${ball.position.x}`);
            }
          }
        }

        if (simulation.elapsed === 0) throw new Error('never stepped');
      },
    ],
    [
      'a cleared round reports the score',
      async () => {
        const simulation = new Simulation(round(), { seed: 'f' });

        simulation.launch();
        for (let step = 0; step < 60 * 120 && !simulation.isCleared; step += 1) {
          simulation.step(1 / 60);
        }

        if (!simulation.isCleared) return;
        if (simulation.score === 0) throw new Error('no score');
        if (simulation.bricks.length !== 0) throw new Error('bricks left');
      },
    ],
    [
      'the simulation is reproducible',
      async () => {
        const first = new Simulation(round(), { seed: 'same' });
        const second = new Simulation(round(), { seed: 'same' });

        first.launch();
        second.launch();

        for (let step = 0; step < 120; step += 1) {
          first.step(1 / 60);
          second.step(1 / 60);
        }

        if (first.balls[0]?.position.x !== second.balls[0]?.position.x) {
          throw new Error('diverged');
        }
      },
    ],
    [
      'the game starts a round',
      async () => {
        const pack = await game.pack('Packs/One');
        const simulation = game.play(pack.rounds[0], { seed: 'g' });

        if (simulation.bricks.length !== 2) throw new Error(String(simulation.bricks.length));
      },
    ],
  ];
}

/**
 * Asserts that the level server is reachable, end to end.
 *
 * A throw-away HTTP server stands in for the gateway, so the whole path runs
 * for real: the catalog is downloaded, parsed, wrapped in the `Catalog` model
 * and every endpoint the header advertises is reached through it.
 *
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function catalogAssertions() {
  return [
    [
      'the level server is read end to end',
      async () => {
        /** @type {string[]} */
        const requests = [];

        const server = createServer((request, response) => {
          requests.push(`${request.method} ${request.url}`);

          if (request.url === '/catalog.php') {
            const base = `http://127.0.0.1:${server.address().port}`;

            response.end(
              [
                'CCatalogWebResponse',
                '{',
                '  Success=1',
                '  SessionID=343882',
                `  Catalog URL=${base}/catalog.php`,
                `  Download URL=${base}/download.php?File=`,
                `  Submit URL=${base}/submit.php`,
                `  Image URL=${base}/images/`,
                `  Rate URL=${base}/rate.php`,
                '}',
                'id,name,rounds,author,gameversion,imageurl,rating,downloads,description',
                '1,Space Pack,26,Reflexive,2,space.jpg,4.1,40,Space rounds',
                '',
              ].join('\r\n'),
            );
            return;
          }

          if (request.url?.startsWith('/download.php')) {
            response.end('level-set-bytes');
            return;
          }

          response.end('Success=1\nErrorMessage=');
        });

        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

        try {
          const base = `http://127.0.0.1:${server.address().port}`;
          const service = await CatalogService.open(`${base}/catalog.php`);

          if (service.size !== 1) throw new Error('size');
          if (service.sessionId !== '343882') throw new Error('sessionId');
          if (service.search('space').length !== 1) throw new Error('search');

          const entry = service.find('Space Pack');
          if (entry === undefined) throw new Error('find');
          if (!entry.url.endsWith('Space%20Pack.RicochetLW')) throw new Error(entry.url);
          if (entry.image !== `${base}/images/space.jpg`) throw new Error(entry.image);

          const { data, file } = await service.download(entry);
          if (file !== 'Space Pack.RicochetLW') throw new Error(file);
          if (new TextDecoder().decode(data) !== 'level-set-bytes') throw new Error('download');

          const submitted = await service.submit('a.RicochetI', new Uint8Array([65]));
          if (!submitted.success) throw new Error('submit');

          const rated = await service.rate('Ada', [{ id: '1', stars: 4 }]);
          if (rated.status !== 200) throw new Error(`rate ${rated.status}`);
          if (requests.length !== 4) throw new Error(requests.join(', '));

          // `open()` with no argument uses the configured catalog, which is
          // what `ricochet.config.json` ends up as in the client.
          setDefaultCatalogUrl(`  ${base}/catalog.php  `);

          try {
            if (getDefaultCatalogUrl() !== `${base}/catalog.php`) throw new Error('configured');

            const configured = await CatalogService.open();

            if (configured.size !== 1) throw new Error('open()');
            if (configured.url !== `${base}/catalog.php`) throw new Error('url');
          } finally {
            setDefaultCatalogUrl(undefined);
          }

          if (getDefaultCatalogUrl() !== undefined) throw new Error('reset');

          let missing = false;

          try {
            await CatalogService.open();
          } catch {
            missing = true;
          }

          if (!missing) throw new Error('open() without a URL did not throw');
        } finally {
          await new Promise((resolve) => server.close(resolve));
        }
      },
    ],
  ];
}

/**
 * Asserts the loader against the real dump, when it is on disk.
 *
 * @returns {Array<[string, () => Promise<void> | void]>} The assertions.
 */
function retailAssertions() {
  return [
    [
      'the retail dump loads',
      async () => {
        if (!existsSync('dump')) return;

        const game = await load('dump');

        try {
          const keys = await game.packKeys();
          if (keys.length === 0) throw new Error('no packs');

          const pack = await game.pack(keys[0]);
          if (pack.length === 0) throw new Error('no rounds');

          const simulation = game.play(pack.rounds[0], { seed: 'retail' });
          if (simulation.bricks.length === 0) throw new Error('no bricks');
        } finally {
          await game.close();
        }
      },
    ],
    [
      'the retail campaign and unlocks match the dump',
      async () => {
        if (!existsSync('dump')) return;

        const game = await load('dump');

        try {
          const profile = await game.profile();
          const quests = await game.quests();

          if (quests.size === 0) throw new Error('no quests');

          const questList = [...quests.values()];
          const sorted = [...questList].sort(
            (left, right) =>
              left.sortRank - right.sortRank ||
              left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }),
          );

          if (questList.some((quest, index) => quest !== sorted[index])) {
            throw new Error('quests are not sorted by Sort Rank and name');
          }

          if (quests.get('Ricochet Infinity.Quest.txt')?.playableLockedPlanets !== 3) {
            throw new Error('Number Of Playable Locked Planets was not read');
          }

          if (quests.get('Episode 2.Quest.txt')?.playableLockedPlanets !== 0) {
            throw new Error('missing Number Of Playable Locked Planets should default to 0');
          }

          const mainQuest = await game.story('Ricochet Infinity.Quest.txt');
          const mainComplete = mainQuest.size > 0 && mainQuest.completed.length >= mainQuest.size;
          const episodeTwo = await game.story('Episode 2.Quest.txt');

          if (episodeTwo.unlocked !== mainComplete) {
            throw new Error('Episode 2 lock does not follow Ricochet Infinity');
          }

          const episodeTwoByKey = await game.story('Episode 2');

          if (episodeTwoByKey.unlocked !== episodeTwo.unlocked) {
            throw new Error('Episode 2 lock changed when looked up by key');
          }

          if (!mainComplete && episodeTwo.requires !== 'Ricochet Infinity') {
            throw new Error('Episode 2 should name Ricochet Infinity as its requirement');
          }

          if (!mainQuest.unlocked || mainQuest.requires !== undefined) {
            throw new Error('Ricochet Infinity should always be unlocked');
          }

          for (const [key, quest] of quests) {
            const story = await game.story(key);

            if (story.size !== quest.planets.length) {
              throw new Error(`${key}: planet count changed while reading the story`);
            }

            const completed = story.planets.filter((entry) => entry.completed).length;

            for (const [index, entry] of story.planets.entries()) {
              if (entry.index !== index) throw new Error(`${key}: planet index ${index}`);

              if (entry.unlocked !== completed >= entry.planet.unlockAfter) {
                throw new Error(`${key}: wrong unlock state for ${entry.planet.name}`);
              }

              const pack = await game.pack(entry.planet.roundSet);
              if (pack.length === 0) {
                throw new Error(`${key}: ${entry.planet.name} has no rounds`);
              }
            }
          }

          const selectables = await game.selectables();

          for (const list of [selectables.ships, selectables.balls]) {
            for (const option of list.options) {
              if (option.unlocked !== option.experience <= profile.experience) {
                throw new Error(`unlock state mismatch for ${option.path}`);
              }
            }
          }

          if (selectables.ships.options.filter((option) => option.experience === 0).length < 4) {
            throw new Error('pre-unlocked ships are missing');
          }

          if (selectables.balls.options.filter((option) => option.experience === 0).length < 2) {
            throw new Error('pre-unlocked balls are missing');
          }

          const black = selectables.ships.options.find(
            (option) => option.name === 'Blackk and Yellow Stripe Player Ship',
          );

          if (black?.experience !== 455) {
            throw new Error('rank ship typo was not resolved against the dump');
          }
        } finally {
          await game.close();
        }
      },
    ],
  ];
}

/**
 * Asserts that `API_NAMES`, `API_VALIDATORS` and `API_HELPERS` agree.
 *
 * @returns {void}
 */
function assertApiCoverage() {
  const names = [...Object.keys(API_VALIDATORS), ...Object.keys(API_HELPERS)].sort();
  const expected = [...API_NAMES].sort();

  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    const missing = expected.filter((name) => !names.includes(name));
    const extra = names.filter((name) => !expected.includes(name));

    throw new Error(
      `API_NAMES disagrees with the validators (missing: ${missing.join(', ') || '—'}; extra: ${extra.join(', ') || '—'})`,
    );
  }
}

/**
 * Runs the per-class phase and the `src/data` connection check.
 *
 * @returns {Promise<{ results: Array<{ name: string, ok: boolean, error?: string }>, connection: ReturnType<typeof checkDataConnection> }>}
 *   The per-class results and the connection report.
 */
async function runClassPhase(report) {
  const results = [];
  const fixtures = await buildApiFixtures();

  assertApiCoverage();

  for (const [name, validate] of Object.entries(API_VALIDATORS)) {
    const result = { name, ok: false, error: undefined };

    try {
      await validate(fixtures ?? {});
      result.ok = true;
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }

    results.push(result);
  }

  for (const [name, validate] of Object.entries(API_HELPERS)) {
    const result = { name, ok: false, error: undefined };

    try {
      await validate();
      result.ok = true;
    } catch (error) {
      result.error = error instanceof Error ? error.message : String(error);
    }

    results.push(result);
  }

  for (const result of results) {
    if (result.ok) report.pass('api', result.name);
    else report.fail('api', result.name, { detail: result.error ?? 'unknown error' });
  }

  const connection = checkDataConnection(report);
  let coverage;
  let levels;
  let community;

  try {
    coverage = fixtures === undefined ? undefined : await checkHashCoverage(fixtures.dump, report);
  } catch (error) {
    coverage = {
      total: 0,
      documents: [],
      assets: [],
      skipped: [],
      missing: [],
      stale: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }

  try {
    levels = fixtures === undefined ? undefined : await checkLevels(fixtures.game, report);
  } catch (error) {
    levels = {
      packs: 0,
      rounds: 0,
      bricks: 0,
      error: error instanceof Error ? error.message : String(error),
    };
    report.fail('api', 'Game#pack', { detail: levels.error });
  }

  try {
    community = checkCommunityLevels(report);
  } catch (error) {
    community = {
      files: 0,
      rounds: 0,
      bricks: 0,
      error: error instanceof Error ? error.message : String(error),
    };
    report.fail('community', 'levels', { detail: community.error });
  }

  return { results, connection, coverage, levels, community };
}

/**
 * Runs the check.
 *
 * @returns {Promise<{ title: string, passed: number, failed: number, elapsed: number }>}
 *   The result of the run.
 */
export async function run() {
  const started = performance.now();
  printSection('api', 'the loader in src/api');

  const root = tempDir('carom-api-');
  const files = fixture();

  writeTree(root, files);
  writeFileSync(join(root, 'r-dump.dat'), zip(files));

  const directory = /** @type {FolderSource} */ (await openSource(root));
  const archive = /** @type {ArchiveSource} */ (await openSource(join(root, 'r-dump.dat')));
  const dump = await Dump.open(join(root, 'r-dump.dat'));
  const game = await Game.open(join(root, 'r-dump.dat'));

  const assertions = [
    ...pathAssertions(),
    ...sourceAssertions(directory, archive),
    ...dumpAssertions(dump),
    ...gameAssertions(game),
    ...profileAssertions(),
    ...settingsAssertions(),
    ...selectableAssertions(),
    ...statisticsAssertions(),
    ...storyAssertions(),
    ...simulationAssertions(game),
    ...catalogAssertions(),
    ...retailAssertions(),
  ];

  let passed = 0;
  let failed = 0;

  try {
    for (const [label, assertion] of assertions) {
      try {
        await assertion();
        passed += 1;
      } catch (error) {
        failed += 1;
        console.log(`  ${c.red(glyph.fail)} ${c.red(`${label}: ${error.message}`)}`);
      }
    }
  } finally {
    await game.close();
    await dump.close();
    await directory.close();
    await archive.close();
    rmSync(root, { recursive: true, force: true });
  }

  // Phase 2: every export of `src/api/`, the `src/api` → `src/data`
  // connection, and every file in `dump/hash.json`. They all run against the
  // real dump, so they are skipped (not failed) when it is not built.
  const report = new Report(reportOptions());
  const { levels, community } = await runClassPhase(report);
  const ok = report.print();

  if (levels !== undefined) {
    printField(
      'levels',
      `${levels.packs} pack(s)   ${levels.rounds} round(s)   ${levels.bricks} brick(s) simulated`,
    );
  }

  if (community !== undefined && community.files > 0) {
    printField(
      'community',
      `${community.files} file(s)   ${community.rounds} round(s)   ${community.bricks} brick(s) simulated`,
    );
  }

  if (!ok) failed += report.failures.length;

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'api', passed, failed, elapsed };
}

// Allow running this file directly (`node test/api.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
