#!/usr/bin/env node
/**
 * Exercises the `levels` command end to end.
 *
 * The fixtures are synthetic level packs written to a temporary folder, so the
 * check runs without a game installation. It covers listing, showing, editing,
 * adding, removing, metadata and thumbnail extraction/replacement for both
 * level packs and bare `.Ricochet` rounds.
 *
 * @module test/levels-command
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { jsonToRicochet } from '../src/builders/utils/ricochet.js';
import { encodeThumbnailBlock } from '../src/builders/utils/thumbnail.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src', 'builders', 'index.js');

/**
 * Runs the CLI and returns its result.
 *
 * @param {string[]} args Command line arguments.
 * @returns {{ status: number | null; stdout: string; stderr: string }} Result.
 */
function cli(args) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

/**
 * Runs the CLI and parses its JSON output.
 *
 * @param {string[]} args Command line arguments.
 * @returns {any} Parsed JSON.
 */
function cliJson(args) {
  const result = cli(args);

  if (result.status !== 0) {
    throw new Error(`levels ${args.join(' ')} failed:\n${result.stderr || result.stdout}`);
  }

  return JSON.parse(result.stdout);
}

/**
 * Builds a minimal valid `.RicochetI` fixture.
 *
 * @param {Buffer} jpeg Thumbnail stored on the first level.
 * @returns {Buffer} Encoded level pack.
 */
function buildPack(jpeg) {
  return jsonToRicochet({
    __class__: 'CRoundSetUserMade',
    'Display Name': 'Fixture Pack',
    Author: 'Tester',
    'Round To Get Image From': 0,
    'Round List': {
      __class__: 'Array',
      'Item Count': 2,
      Round: [
        {
          __class__: 'CBrickLayout',
          'Display Name': 'First',
          Author: 'Ada',
          'Background Type': 'Environments/!None',
          'Compressed Thumbnail': encodeThumbnailBlock(jpeg),
          Bricks: { __class__: 'Array' },
        },
        {
          __class__: 'CBrickLayout',
          'Display Name': 'Second',
          Author: 'Grace',
          'Background Type': 'Environments/!None',
          Bricks: { __class__: 'Array' },
        },
      ],
    },
  });
}

/**
 * Builds a minimal bare `.Ricochet` fixture.
 *
 * @returns {Buffer} Encoded round.
 */
function buildRound() {
  return jsonToRicochet({
    __class__: 'CBrickLayout',
    'Display Name': 'Bare Round',
    Author: 'Tester',
    'Background Type': 'Environments/!None',
    Bricks: { __class__: 'Array' },
  });
}

export async function run() {
  const started = performance.now();
  printSection('levels', 'levels command (list/show/edit/add/remove/thumbnails)');

  const sandbox = tempDir('carom-levels-');
  const packPath = join(sandbox, 'pack.RicochetI');
  const roundPath = join(sandbox, 'round.Ricochet');
  const jpegPath = join(sandbox, 'thumb.jpg');
  const pngPath = join(sandbox, 'thumb.png');
  const jpeg = await sharp({
    create: { width: 4, height: 3, channels: 3, background: { r: 200, g: 30, b: 30 } },
  })
    .jpeg()
    .toBuffer();
  const png = await sharp({
    create: { width: 6, height: 5, channels: 3, background: { r: 10, g: 120, b: 220 } },
  })
    .png()
    .toBuffer();

  writeFileSync(jpegPath, jpeg);
  writeFileSync(pngPath, png);
  writeFileSync(packPath, buildPack(jpeg));
  writeFileSync(roundPath, buildRound());

  /** @type {Array<[string, () => void | Promise<void>]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  test('list returns the level summaries as JSON', () => {
    const levels = cliJson(['levels', 'list', packPath, '--json']);

    if (levels.length !== 2) throw new Error(`levels = ${levels.length}`);
    if (levels[0].name !== 'First' || levels[1].name !== 'Second') throw new Error('names');
    if (levels[0].thumbnail?.mime !== 'image/jpeg') throw new Error('thumbnail metadata');
    if (levels[1].thumbnail !== null) throw new Error('second level should have no thumbnail');
    if ('data' in levels[0]) throw new Error('list --json leaked raw level data');
  });

  test('show returns the full level', () => {
    const level = cliJson(['levels', 'show', packPath, '0']);

    if (level.name !== 'First') throw new Error('name');
    if (level.data?.__class__ !== 'CBrickLayout') throw new Error('data');
  });

  test('metadata reads and updates pack fields', () => {
    const before = cliJson(['levels', 'metadata', packPath]);

    if (before.metadata['Display Name'] !== 'Fixture Pack') throw new Error('initial metadata');

    const updated = cliJson([
      'levels',
      'metadata',
      packPath,
      '--set',
      'Description=Updated pack',
      '--set',
      'Sort Rank=42',
      '--unset',
      'Author',
      '--json',
    ]);

    if (updated.metadata.Description !== 'Updated pack') throw new Error('description');
    if (updated.metadata['Sort Rank'] !== 42) throw new Error('sort rank');
    if ('Author' in updated.metadata) throw new Error('author was not removed');
  });

  test('edit changes level fields', () => {
    const result = cliJson([
      'levels',
      'edit',
      packPath,
      '0',
      '--set',
      'Display Name=Renamed',
      '--set',
      'Author=Ada Lovelace',
      '--json',
    ]);

    if (result.level.name !== 'Renamed') throw new Error('name');
    if (result.level.author !== 'Ada Lovelace') throw new Error('author');
  });

  test('add appends and clones levels', () => {
    const appended = cliJson([
      'levels',
      'add',
      packPath,
      '--name',
      'Third',
      '--author',
      'Grace',
      '--background',
      'Environments/!None',
      '--json',
    ]);

    if (appended.index !== 2) throw new Error(`index = ${appended.index}`);

    const cloned = cliJson([
      'levels',
      'add',
      packPath,
      '--from',
      '0',
      '--name',
      'Clone',
      '--index',
      '1',
      '--json',
    ]);

    if (cloned.index !== 1) throw new Error(`clone index = ${cloned.index}`);

    const names = cliJson(['levels', 'list', packPath, '--json']).map((level) => level.name);

    if (names.join(',') !== 'Renamed,Clone,Second,Third') throw new Error(names.join(','));
  });

  test('remove deletes a level', () => {
    const result = cliJson(['levels', 'remove', packPath, '1', '--json']);

    if (result.removed.name !== 'Clone') throw new Error('removed');
    if (result.remaining !== 3) throw new Error(`remaining = ${result.remaining}`);
  });

  test('extracts one thumbnail and all thumbnails', () => {
    const one = join(sandbox, 'one.jpg');
    const directory = join(sandbox, 'thumbs');

    cliJson(['levels', 'thumbnail', packPath, '0', '-o', one, '--json']);

    if (readFileSync(one).subarray(0, 2).toString('hex') !== 'ffd8') {
      throw new Error('single thumbnail is not a JPEG');
    }

    const all = cliJson(['levels', 'thumbnails', packPath, '-o', directory, '--json']);

    if (all.length !== 1) throw new Error(`extracted ${all.length} thumbnails`);
    if (readdirSync(directory).length !== 1) throw new Error('thumbnail folder');
  });

  test('set-thumbnail converts PNG to JPEG and keeps the pack valid', () => {
    const output = join(sandbox, 'updated.RicochetI');

    const result = cliJson([
      'levels',
      'set-thumbnail',
      packPath,
      '1',
      pngPath,
      '-o',
      output,
      '--json',
    ]);

    if (result.mime !== 'image/jpeg') throw new Error(result.mime);

    const levels = cliJson(['levels', 'list', output, '--json']);

    if (levels[1].thumbnail?.mime !== 'image/jpeg') throw new Error('converted thumbnail');
    if (levels[1].thumbnail.width !== 6 || levels[1].thumbnail.height !== 5) {
      throw new Error('converted dimensions');
    }
  });

  test('set-thumbnail rejects invalid images without writing output', () => {
    const bogus = join(sandbox, 'bogus.jpg');
    const output = join(sandbox, 'bogus.RicochetI');

    writeFileSync(bogus, 'not an image');

    const result = cli(['levels', 'set-thumbnail', packPath, '0', bogus, '-o', output]);

    if (result.status === 0) throw new Error('invalid image was accepted');
    if (existsSync(output)) throw new Error('invalid image wrote an output file');
  });

  test('a bare .Ricochet can be inspected and edited but not have levels added', () => {
    const levels = cliJson(['levels', 'list', roundPath, '--json']);

    if (levels.length !== 1 || levels[0].name !== 'Bare Round') throw new Error('list');

    const edited = cliJson([
      'levels',
      'edit',
      roundPath,
      '0',
      '--set',
      'Display Name=Edited Round',
      '--json',
    ]);

    if (edited.level.name !== 'Edited Round') throw new Error('edit');

    const added = cli(['levels', 'add', roundPath, '--name', 'Nope']);

    if (added.status === 0) throw new Error('added a level to a bare round');
  });

  test('the last level of a pack cannot be removed', () => {
    const single = join(sandbox, 'single.RicochetI');

    writeFileSync(
      single,
      jsonToRicochet({
        __class__: 'CRoundSetUserMade',
        'Display Name': 'Single',
        'Round List': {
          __class__: 'Array',
          'Item Count': 1,
          Round: {
            __class__: 'CBrickLayout',
            'Display Name': 'Only',
            Bricks: { __class__: 'Array' },
          },
        },
      }),
    );

    const result = cli(['levels', 'remove', single, '0']);

    if (result.status === 0) throw new Error('removed the last level');
    if (!`${result.stderr}${result.stdout}`.includes('at least one level')) {
      throw new Error(result.stderr || result.stdout);
    }
  });

  let passed = 0;
  let failed = 0;

  try {
    for (const [name, body] of assertions) {
      try {
        await body();
        passed += 1;
      } catch (error) {
        failed += 1;
        console.log(
          `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
        );
      }
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'levels', passed, failed, elapsed };
}

// Allow running this file directly (`node test/levels-command.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
