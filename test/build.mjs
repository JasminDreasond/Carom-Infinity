#!/usr/bin/env node
/**
 * Exercises the build entry point, the manifest validator and the mod type
 * checker.
 *
 * The pipeline itself needs a game installation, so the check focuses on the
 * parts that do not: the CLI dispatch (`--help` / `--list`), the asset
 * validator over a synthetic `dump/`, and the suffix mapping of `mods check`.
 *
 * @module test/build
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatHelp } from '../src/builders/browser/cli.js';
import { validateAssets } from '../src/builders/utils/validate.js';
import { extractGameData, findArchive } from '../src/builders/utils/extract.js';
import { createZip } from '../src/builders/zip/zip-writer.js';
import { MOD_TYPES, groupByType, modTypeOf } from '../src/builders/mods/typecheck.js';
import { DUMP_TYPES, typeCoverage } from '../src/builders/utils/typecheck.js';
import { GAME_USER_AGENT, VERSION } from '../src/utils/version.mjs';
import { captureConsole } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * Runs the builder CLI and returns its stdout.
 *
 * @param {string[]} args Arguments to pass.
 * @returns {string} The standard output.
 */
function cli(args) {
  return execFileSync(process.execPath, [join(ROOT, 'src/builders/index.js'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export async function run() {
  const started = performance.now();
  printSection('build', 'CLI dispatch, manifest validator and mod type checker');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  // ------------------------------------------------------------ CLI
  test('--help prints the usage', () => {
    const output = cli(['--help']);
    if (!output.includes('Carom Infinity')) throw new Error('no banner');
    if (!output.includes('--game')) throw new Error('no --game');
  });

  test('--list prints the builders', () => {
    const output = cli(['--list']);
    for (const name of ['sprites', 'bricks', 'backgrounds', 'levels', 'audio']) {
      if (!output.includes(name)) throw new Error(`missing ${name}`);
    }
  });

  test('formatHelp appends the host footer only when asked', () => {
    const plain = formatHelp();
    const developer = formatHelp('Developer commands:');

    if (plain.includes('Developer commands:')) {
      throw new Error('the footer leaked into the regular CLI');
    }

    if (!developer.endsWith('\n\nDeveloper commands:')) {
      throw new Error('the host help footer is missing');
    }
  });

  // ------------------------------------------------------- version.mjs
  test('version.mjs mirrors package.json', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    if (VERSION !== manifest.version) throw new Error(`${VERSION} != ${manifest.version}`);
    if (!GAME_USER_AGENT.endsWith(VERSION)) throw new Error(GAME_USER_AGENT);
  });

  // ------------------------------------------------------- mods/typecheck
  test('modTypeOf maps the longest suffix', () => {
    if (modTypeOf('a.PowerUp.json') !== 'PowerUp') throw new Error('PowerUp');
    if (modTypeOf('a.achievement.txt.json') !== 'Achievement') throw new Error('achievement');
    if (modTypeOf('a.txt.json') !== 'ReflexiveObject') throw new Error('txt');
    if (modTypeOf('a.bin') !== undefined) throw new Error('bin');
    if (modTypeOf('a.PowerUp') !== undefined) throw new Error('no .json');
  });

  test('MOD_TYPES has no empty suffix', () => {
    for (const [suffix, type] of Object.entries(MOD_TYPES)) {
      if (!suffix.startsWith('.')) throw new Error(suffix);
      if (typeof type !== 'string' || type.length === 0) throw new Error(suffix);
    }
  });

  test('wrapped dump documents keep their generic type in coverage', () => {
    for (const folder of ['particles', 'particle_systems', 'audio_groups', 'overlays']) {
      if (
        typeof DUMP_TYPES[folder] !== 'string' ||
        !DUMP_TYPES[folder].startsWith('ReflexiveDocument<')
      ) {
        throw new Error(`${folder} is not wrapped in ReflexiveDocument<T>`);
      }
    }

    const coverage = typeCoverage([
      'ReflexiveDocument<ParticleSystem>',
      'ReflexiveDocument<AudioGroup>',
    ]);

    if (!coverage.covered.includes('ParticleSystem') || !coverage.covered.includes('AudioGroup')) {
      throw new Error('typeCoverage did not unwrap ReflexiveDocument<T>');
    }
  });

  const sandbox = tempDir('carom-build-');

  test('groupByType coerces the documents in place', () => {
    const root = join(sandbox, 'mod');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'a.PowerUp.json'), JSON.stringify({ weight: '12' }));
    writeFileSync(join(root, 'b.bin'), 'not a document');

    const groups = groupByType(root);
    if (!groups.has('PowerUp')) throw new Error('no PowerUp group');
    if (groups.get('PowerUp').length !== 1) throw new Error('wrong count');

    const coerced = JSON.parse(readFileSync(join(root, 'a.PowerUp.json'), 'utf8'));
    if (coerced.weight !== 12) throw new Error(`weight = ${JSON.stringify(coerced.weight)}`);
  });

  // ------------------------------------------------------- extract.js
  test('findArchive finds the archive variants', () => {
    const gameDir = join(sandbox, 'game');
    mkdirSync(gameDir, { recursive: true });
    writeFileSync(join(gameDir, 'Data.dat'), '');
    if (!findArchive(gameDir).endsWith('Data.dat')) throw new Error('not found');
  });

  test('findArchive rejects a folder without data.dat', () => {
    const empty = join(sandbox, 'empty-game');
    mkdirSync(empty, { recursive: true });
    let threw = false;
    try {
      findArchive(empty);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a throw');
  });

  test('extractGameData unpacks assets and copies allowed game files', async () => {
    const gameDir = join(sandbox, 'install');
    const extractedDir = join(sandbox, 'extracted');
    mkdirSync(join(gameDir, 'Rounds'), { recursive: true });
    mkdirSync(join(gameDir, 'GLCache'), { recursive: true });
    writeFileSync(join(gameDir, 'Stats.dat'), 'profile');
    writeFileSync(join(gameDir, 'GLCache', 'shader.bin'), 'skip me');
    writeFileSync(join(gameDir, 'Rounds', 'Level.RicochetI'), 'round');

    // A synthetic data.dat: a normal ZIP with two files.
    writeFileSync(
      join(gameDir, 'data.dat'),
      createZip([
        { name: 'Resources/a.txt', data: Buffer.from('a') },
        { name: 'Resources/b.txt', data: Buffer.from('b') },
      ]),
    );

    const config = {
      root: sandbox,
      gameDir,
      extractedDir,
      assetsDir: join(extractedDir, 'assets'),
      gameOutDir: join(extractedDir, 'game'),
    };

    // `extractGameData()` logs its progress; keep the suite output clean.
    const { result: first } = await captureConsole(() => extractGameData(config));
    if (first.assets !== 2) throw new Error(`assets = ${first.assets}`);
    if (first.game !== 2) throw new Error(`game = ${first.game}`);
    if (first.cached) throw new Error('reported cached');

    // Stats.dat and Rounds/ are copied, GLCache/ and data.dat are not.
    const copied = readdirSync(join(extractedDir, 'game')).sort();
    if (copied.join(',') !== 'Rounds,Stats.dat') throw new Error(copied.join(','));

    const { result: second } = await captureConsole(() => extractGameData(config));
    if (!second.cached) throw new Error('did not reuse the cache');
  });

  // ----------------------------------------------------- validateAssets
  test('validateAssets reports missing and orphan assets', async () => {
    const dataDir = join(sandbox, 'data');
    const outDir = join(sandbox, 'assets');
    const assetsDir = join(sandbox, 'extracted-assets');
    mkdirSync(join(sandbox, 'dump'), { recursive: true });
    mkdirSync(join(dataDir, 'backgrounds'), { recursive: true });
    mkdirSync(outDir, { recursive: true });
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, 'a.png'), 'source');

    writeFileSync(
      join(dataDir, 'backgrounds', 'a.json'),
      JSON.stringify({ image: 'assets/sprites/a.png' }),
    );
    // An orphan file no manifest references.
    mkdirSync(join(outDir, 'sprites'), { recursive: true });
    writeFileSync(join(outDir, 'sprites', 'orphan.png'), 'x');

    const report = await validateAssets({
      root: sandbox,
      dumpDir: join(sandbox, 'dump'),
      dataDir,
      outDir,
      assetsDir,
      isProduction: false,
      skipMovies: true,
    });

    if (report.dataFiles !== 1) throw new Error(`dataFiles = ${report.dataFiles}`);
    if (report.references !== 1) throw new Error(`references = ${report.references}`);
    if (report.missing.length !== 1) throw new Error(`missing = ${report.missing.length}`);
    if (report.orphans.length !== 1) throw new Error(`orphans = ${report.orphans.length}`);
    if (report.hashes.count === 0) throw new Error('no hash manifest');
  });

  test('validateAssets rejects a non-object config', async () => {
    let threw = false;
    try {
      // @ts-expect-error -- deliberately wrong type.
      await validateAssets(null);
    } catch {
      threw = true;
    }
    if (!threw) throw new Error('expected a throw');
  });

  // ------------------------------------------------ validate: coverage
  //
  // `checkCoverage()` is the only caller of `isPng()` and `isEmptyFile()`,
  // so the cases below build the smallest `extracted/assets` tree that
  // reaches them.

  /**
   * Builds a coverage fixture.
   *
   * @param {string} name Sandbox sub-folder.
   * @returns {{ config: any; png: string; frame: string }} The fixture.
   */
  const coverageFixture = (name) => {
    const root = join(sandbox, name);
    const assetsDir = join(root, 'extracted');
    const outDir = join(root, 'dump', 'assets');
    const frame = join(assetsDir, 'Cache', 'sprite.frame');
    const png = join(outDir, 'sprites', 'sprite.png');

    mkdirSync(join(assetsDir, 'Cache'), { recursive: true });
    mkdirSync(join(outDir, 'sprites'), { recursive: true });
    mkdirSync(join(root, 'dump', 'data'), { recursive: true });
    writeFileSync(frame, 'source');

    return {
      config: {
        root,
        dumpDir: join(root, 'dump'),
        dataDir: join(root, 'dump', 'data'),
        outDir,
        assetsDir,
        isProduction: false,
        skipMovies: true,
      },
      png,
      frame,
    };
  };

  test('checkCoverage accepts a decoded PNG', async () => {
    const { config, png } = coverageFixture('coverage-png');
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]));

    const report = await validateAssets(config);
    if (report.coverage.mismatched !== 0) {
      throw new Error(`mismatched = ${report.coverage.mismatched}`);
    }
  });

  test('checkCoverage rejects a file that is not a PNG', async () => {
    const { config, png } = coverageFixture('coverage-bad-png');
    writeFileSync(png, 'not a png');

    const report = await validateAssets(config);
    if (report.coverage.mismatched !== 1) {
      throw new Error(`mismatched = ${report.coverage.mismatched}`);
    }
  });

  test('checkCoverage rejects a truncated PNG header', async () => {
    const { config, png } = coverageFixture('coverage-short-png');
    writeFileSync(png, Buffer.from([0x89, 0x50]));

    const report = await validateAssets(config);
    if (report.coverage.mismatched !== 1) {
      throw new Error(`mismatched = ${report.coverage.mismatched}`);
    }
  });

  test('checkCoverage skips an empty movie placeholder', async () => {
    const { config } = coverageFixture('coverage-empty-movie');
    const movies = join(config.assetsDir, 'Movies');
    mkdirSync(movies, { recursive: true });
    writeFileSync(join(movies, '!none.swf'), '');

    const report = await validateAssets({ ...config, skipMovies: false });
    const group = report.coverage.groups.find((entry) => entry.label === 'movies');

    if (group === undefined) throw new Error('no movies group');
    if (group.total !== 0) throw new Error(`total = ${group.total}`);
  });

  test('validateAssets writes dump/hash.json', async () => {
    const dumpDir = join(sandbox, 'dump2');
    const dataDir = join(sandbox, 'data2');
    const outDir = join(sandbox, 'assets2');
    const assetsDir = join(sandbox, 'extracted-assets2');
    mkdirSync(dumpDir, { recursive: true });
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, 'a.txt'), 'hello');

    await validateAssets({
      root: sandbox,
      dumpDir,
      dataDir,
      outDir,
      assetsDir,
      isProduction: false,
      skipMovies: true,
    });

    const manifest = JSON.parse(readFileSync(join(dumpDir, 'hash.json'), 'utf8'));
    if (!manifest.files.some((entry) => entry.file === 'a.txt')) {
      throw new Error(JSON.stringify(manifest.files));
    }
  });

  let passed = 0;
  let failed = 0;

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

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'build', passed, failed, elapsed };
}

// Allow running this file directly (`node test/build.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
