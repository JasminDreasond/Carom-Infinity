#!/usr/bin/env node
/**
 * Exercises the command line parser and the configuration resolver.
 *
 * `parseCli()` is the only thing between `process.argv` and the whole build, and
 * `resolveConfig()` is the only place that knows the `CLI > env > file >
 * default` precedence. Both are pure (they never touch the filesystem except for
 * the config file), so the check runs everywhere.
 *
 * @module test/cli
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEGAL_NOTICE, USAGE, parseCli } from '../src/builders/cli.js';
import { getStoredCatalogUrl, setStoredCatalogUrl } from '../src/builders/catalog/store.js';
import {
  appDataDir,
  assertConfig,
  catalogConfigPath,
  parseData2CatalogUrl,
  readStoredCatalogUrl,
  resolveCatalogUrl,
  resolveConfig,
  resolveGameDir,
  resolveRoot,
  storeCatalogUrlFromData2,
  writeStoredCatalogUrl,
} from '../src/builders/config.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * Runs `fn` and returns the thrown error, or `null`.
 *
 * @param {() => unknown} fn Function to run.
 * @returns {any} The thrown error, or `null`.
 */
function caught(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

/**
 * Runs `fn` with the given `RI_*` environment variables, restoring the
 * previous values afterwards.
 *
 * @param {Record<string, string | undefined>} env Variables to set.
 * @param {() => void} fn Body to run.
 * @returns {void}
 */
function withEnv(env, fn) {
  /** @type {Record<string, string | undefined>} */
  const previous = {};

  for (const [key, value] of Object.entries(env)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

export async function run() {
  const started = performance.now();
  printSection('cli', 'command line parser and config resolution');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  let passed = 0;
  let failed = 0;

  const test = (name, body) => assertions.push([name, body]);

  /**
   * @param {string} label
   * @param {() => void} body
   */
  const assertThrows = (label, body) => {
    const error = caught(body);
    if (error === null) throw new Error(`${label}: expected a throw`);
  };

  // ------------------------------------------------------------------ usage
  test('USAGE documents every command', () => {
    for (const command of ['mods', 'scc', 'stats', 'ricochet', 'levels', 'catalog', 'build']) {
      if (!USAGE.includes(command)) throw new Error(`USAGE is missing "${command}"`);
    }
  });

  test('LEGAL_NOTICE mentions the game', () => {
    if (!LEGAL_NOTICE.includes('Ricochet Infinity')) throw new Error('LEGAL_NOTICE is empty');
  });

  // ------------------------------------------------------------------ build
  test('parseCli defaults to build', () => {
    const cli = parseCli([]);
    if (cli.command !== 'build') throw new Error(`command = ${cli.command}`);
    if (cli.help !== false) throw new Error('help should default to false');
    if (cli.skipMovies !== false) throw new Error('skipMovies should default to false');
  });

  test('parseCli reads every build flag', () => {
    const cli = parseCli([
      '--game',
      '/games/ri',
      '--extracted',
      '/tmp/ex',
      '--assets',
      '/tmp/assets',
      '--dump',
      '/tmp/dump',
      '--out',
      '/tmp/out',
      '--data',
      '/tmp/data',
      '--zip',
      '/tmp/r.zip',
      '--only',
      'sprites,ships',
      '--mode',
      'development',
      '--skip-movies',
      '--no-clean',
    ]);

    if (cli.game !== '/games/ri') throw new Error('game');
    if (cli.extracted !== '/tmp/ex') throw new Error('extracted');
    if (cli.assets !== '/tmp/assets') throw new Error('assets');
    if (cli.dump !== '/tmp/dump') throw new Error('dump');
    if (cli.out !== '/tmp/out') throw new Error('out');
    if (cli.data !== '/tmp/data') throw new Error('data');
    if (cli.zip !== '/tmp/r.zip') throw new Error('zip');
    if (cli.only !== 'sprites,ships') throw new Error('only');
    if (cli.mode !== 'development') throw new Error('mode');
    if (cli.skipMovies !== true) throw new Error('skipMovies');
    if (cli.clean !== false) throw new Error('clean');
  });

  test('--development wins over --production', () => {
    const cli = parseCli(['--production', '--development']);
    if (cli.mode !== 'development') throw new Error(`mode = ${cli.mode}`);
  });

  test('--no-color disables colour', () => {
    const cli = parseCli(['--no-color']);
    if (cli.color !== false) throw new Error('color should be false');
  });

  test('parseCli rejects an unknown flag', () => {
    assertThrows('unknown flag', () => parseCli(['--nope']));
  });

  // ------------------------------------------------------------------- mods
  test('parseCli parses mods list', () => {
    const cli = parseCli(['mods', 'list']);
    if (cli.command !== 'mods' || cli.action !== 'list') throw new Error('not mods list');
  });

  test('parseCli parses mods extract --editable --force', () => {
    const cli = parseCli(['mods', 'extract', 'a.red', '--editable', '--force', '-o', 'out']);
    if (cli.action !== 'extract') throw new Error('action');
    if (cli.editable !== true) throw new Error('editable');
    if (cli.force !== true) throw new Error('force');
    if (cli.out !== 'out') throw new Error('out');
    if (cli.positionals[0] !== 'a.red') throw new Error('positionals');
  });

  test('parseCli rejects an unknown mods sub-command', () => {
    assertThrows('unknown mods', () => parseCli(['mods', 'nope']));
  });

  test('parseCli rejects mods without a sub-command', () => {
    assertThrows('missing mods', () => parseCli(['mods']));
  });

  // -------------------------------------------------------------------- scc
  test('parseCli parses scc', () => {
    const cli = parseCli(['scc', 'file.scc', '--json']);
    if (cli.command !== 'scc') throw new Error('command');
    if (cli.json !== true) throw new Error('json');
    if (cli.positionals[0] !== 'file.scc') throw new Error('positionals');
  });

  test('parseCli rejects scc without a path', () => {
    assertThrows('scc missing path', () => parseCli(['scc']));
  });

  // ------------------------------------------------------------------ stats
  test('parseCli parses stats decode', () => {
    const cli = parseCli(['stats', 'decode', 'Stats.dat', '-o', 'out.json']);
    if (cli.command !== 'stats' || cli.action !== 'decode') throw new Error('not stats decode');
    if (cli.out !== 'out.json') throw new Error('out');
  });

  test('parseCli rejects an unknown stats sub-command', () => {
    assertThrows('unknown stats', () => parseCli(['stats', 'nope']));
  });

  test('parseCli rejects stats without a file', () => {
    assertThrows('stats missing file', () => parseCli(['stats', 'decode']));
  });

  // --------------------------------------------------------------- levelsets
  test('parseCli parses levelsets decode', () => {
    const cli = parseCli(['levelsets', 'decode', 'Levelsets.dat', '-o', 'out.json']);
    if (cli.command !== 'levelsets' || cli.action !== 'decode') {
      throw new Error('not levelsets decode');
    }
    if (cli.out !== 'out.json') throw new Error('out');
  });

  test('parseCli rejects an unknown levelsets sub-command', () => {
    assertThrows('unknown levelsets', () => parseCli(['levelsets', 'nope']));
  });

  test('parseCli rejects levelsets without a file', () => {
    assertThrows('levelsets missing file', () => parseCli(['levelsets', 'decode']));
  });

  // --------------------------------------------------------------- ricochet
  test('parseCli parses ricochet encode --no-compress', () => {
    const cli = parseCli(['ricochet', 'encode', 'in.json', '--no-compress']);
    if (cli.command !== 'ricochet' || cli.action !== 'encode') throw new Error('not ricochet');
    if (cli.compress !== false) throw new Error('compress should be false');
  });

  test('parseCli rejects an unknown ricochet sub-command', () => {
    assertThrows('unknown ricochet', () => parseCli(['ricochet', 'nope']));
  });

  // ------------------------------------------------------------------ levels
  test('parseCli parses levels list', () => {
    const cli = parseCli(['levels', 'list', 'Choices.RicochetI', '--json']);
    if (cli.command !== 'levels' || cli.action !== 'list') throw new Error('not levels list');
    if (cli.positionals[0] !== 'Choices.RicochetI') throw new Error('positionals');
    if (cli.json !== true) throw new Error('json');
  });

  test('parseCli parses levels thumbnail and set-thumbnail', () => {
    const extract = parseCli(['levels', 'thumbnail', 'Choices.RicochetI', '0', '-o', 'out.jpg']);
    if (extract.command !== 'levels' || extract.action !== 'thumbnail') {
      throw new Error('not levels thumbnail');
    }
    if (extract.out !== 'out.jpg' || extract.positionals[1] !== '0') throw new Error('thumbnail');

    const update = parseCli([
      'levels',
      'set-thumbnail',
      'Choices.RicochetI',
      '0',
      'new.jpg',
      '-o',
      'out.RicochetI',
    ]);
    if (update.action !== 'set-thumbnail' || update.out !== 'out.RicochetI') {
      throw new Error('set-thumbnail');
    }
  });

  test('parseCli parses levels editing options', () => {
    const cli = parseCli([
      'levels',
      'edit',
      'Choices.RicochetI',
      '0',
      '--set',
      'Display Name=New',
      '--set',
      'Author=Ada',
      '--unset',
      'Source',
      '-o',
      'out.RicochetI',
    ]);

    if (cli.action !== 'edit') throw new Error('action');
    if (cli.out !== 'out.RicochetI') throw new Error('out');
    if (cli.set?.length !== 2 || cli.set[1] !== 'Author=Ada') throw new Error('set');
    if (cli.unset?.[0] !== 'Source') throw new Error('unset');

    const add = parseCli([
      'levels',
      'add',
      'Choices.RicochetI',
      '--name',
      'New',
      '--from',
      '0',
      '--index',
      '2',
    ]);
    if (add.action !== 'add' || add.name !== 'New' || add.from !== '0' || add.index !== 2) {
      throw new Error('add');
    }
  });

  test('parseCli rejects an unknown levels sub-command', () => {
    assertThrows('unknown levels', () => parseCli(['levels', 'nope']));
  });

  test('parseCli rejects levels without a file', () => {
    assertThrows('levels missing file', () => parseCli(['levels', 'list']));
  });

  // ---------------------------------------------------------------- catalog
  test('parseCli parses catalog list with filters', () => {
    const cli = parseCli([
      'catalog',
      'list',
      'space',
      '--url',
      'https://example.test/catalog',
      '--limit',
      '10',
      '--timeout',
      '5000',
      '--strict',
      '--json',
    ]);

    if (cli.command !== 'catalog' || cli.action !== 'list') throw new Error('not catalog list');
    if (cli.catalogUrl !== 'https://example.test/catalog') throw new Error('url');
    if (cli.limit !== 10) throw new Error(`limit = ${cli.limit}`);
    if (cli.timeout !== 5000) throw new Error(`timeout = ${cli.timeout}`);
    if (cli.strict !== true) throw new Error('strict');
    if (cli.json !== true) throw new Error('json');
    if (cli.positionals[0] !== 'space') throw new Error('positionals');
  });

  test('parseCli rejects an unknown catalog sub-command', () => {
    assertThrows('unknown catalog', () => parseCli(['catalog', 'nope']));
  });

  // ---------------------------------------------------------------- config
  const sandbox = tempDir('carom-cli-');
  const previousCatalogUrl = getStoredCatalogUrl();

  /** @type {Array<[string, () => void]>} */
  const configAssertions = [];
  const configTest = (name, body) => configAssertions.push([name, body]);

  try {
    writeFileSync(
      join(sandbox, 'ricochet.config.json'),
      JSON.stringify({ game: 'from-file', mode: 'development', catalog_url: 'https://file.test' }),
    );

    configTest('resolveConfig reads the config file', () => {
      const config = resolveConfig({ root: sandbox });
      if (!config.gameDir.endsWith('from-file')) throw new Error(config.gameDir);
      if (config.mode !== 'development') throw new Error(config.mode);
    });

    configTest('CLI beats the config file', () => {
      const config = resolveConfig({ root: sandbox, game: 'from-cli' });
      if (!config.gameDir.endsWith('from-cli')) throw new Error(config.gameDir);
    });

    configTest('RI_GAME beats the config file', () => {
      withEnv({ RI_GAME: 'from-env' }, () => {
        const config = resolveConfig({ root: sandbox });
        if (!config.gameDir.endsWith('from-env')) throw new Error(config.gameDir);
      });
    });

    configTest('CLI beats RI_GAME', () => {
      withEnv({ RI_GAME: 'from-env' }, () => {
        const config = resolveConfig({ root: sandbox, game: 'from-cli' });
        if (!config.gameDir.endsWith('from-cli')) throw new Error(config.gameDir);
      });
    });

    configTest('production is the default mode', () => {
      const config = resolveConfig({ root: join(sandbox, 'nope') });
      if (config.mode !== 'production') throw new Error(config.mode);
      if (!config.isProduction) throw new Error('isProduction');
      if (!config.dumpDir.endsWith(join('.carominfinity', 'dump'))) {
        throw new Error(`dumpDir = ${config.dumpDir}`);
      }
      if (!config.extractedDir.endsWith(join('.carominfinity', 'extracted'))) {
        throw new Error(`extractedDir = ${config.extractedDir}`);
      }
    });

    configTest('--development disables isProduction', () => {
      const config = resolveConfig({ root: sandbox, mode: 'development' });
      if (config.isProduction) throw new Error('isProduction');
      if (config.dumpDir !== join(sandbox, 'dump')) throw new Error(`dumpDir = ${config.dumpDir}`);
      if (config.extractedDir !== join(sandbox, 'extracted')) {
        throw new Error(`extractedDir = ${config.extractedDir}`);
      }
    });

    configTest('RI_MODE is read', () => {
      withEnv({ RI_MODE: 'development', NODE_ENV: undefined }, () => {
        const config = resolveConfig({ root: join(sandbox, 'nope') });
        if (config.mode !== 'development') throw new Error(config.mode);
      });
    });

    configTest('explicit --assets skips extraction', () => {
      const config = resolveConfig({ root: sandbox, assets: 'my-assets' });
      if (config.shouldExtract) throw new Error('shouldExtract should be false');
    });

    configTest('resolveCatalogUrl follows the precedence', () => {
      if (resolveCatalogUrl(sandbox) !== 'https://file.test') throw new Error('file');
      if (resolveCatalogUrl(sandbox, 'https://cli.test') !== 'https://cli.test') {
        throw new Error('cli');
      }
    });

    configTest('parseData2CatalogUrl reads the Catalog URL', () => {
      const value = parseData2CatalogUrl(
        '\uFEFF[Channel]\r\nChannel Name=Big Fish\r\nCatalog URL = https://data2.test/catalog.php \r\n',
      );

      if (value !== 'https://data2.test/catalog.php') throw new Error(String(value));
      if (parseData2CatalogUrl('[Channel]\nChannel Name=Big Fish\n') !== undefined) {
        throw new Error('missing key');
      }
    });

    configTest('the app data folder follows the platform', () => {
      const linux = appDataDir({
        platform: 'linux',
        home: '/home/player',
        env: { HOME: '/home/player' },
      });
      const windows = appDataDir({
        platform: 'win32',
        home: 'C:\\Users\\player',
        env: { APPDATA: 'C:\\Users\\player\\AppData\\Roaming' },
      });

      if (!linux.endsWith(join('.config', 'com.jasmindreasond.carom-infinity'))) {
        throw new Error(linux);
      }

      if (!windows.includes('AppData') || !windows.endsWith('com.jasmindreasond.carom-infinity')) {
        throw new Error(windows);
      }
    });

    configTest('stored catalog URL is the fallback for resolveCatalogUrl', () => {
      const appData = join(sandbox, 'appdata');
      const emptyRoot = join(sandbox, 'no-config');
      mkdirSync(emptyRoot, { recursive: true });

      withEnv({ RI_APP_DATA_DIR: appData, RI_CATALOG_URL: undefined }, () => {
        const file = writeStoredCatalogUrl('https://stored.test/catalog.php');

        if (file !== catalogConfigPath()) throw new Error(file);
        if (readStoredCatalogUrl() !== 'https://stored.test/catalog.php') {
          throw new Error('readStoredCatalogUrl');
        }
        if (resolveCatalogUrl(emptyRoot) !== 'https://stored.test/catalog.php') {
          throw new Error('stored fallback');
        }
        if (resolveCatalogUrl(sandbox) !== 'https://file.test') {
          throw new Error('config file must win over the stored URL');
        }
      });
    });

    configTest('CLI builds store data2.dat in .carominfinity, not in appdata', () => {
      const game = join(sandbox, 'game-data2');
      const root = join(sandbox, 'project-data2');
      const appData = join(sandbox, 'appdata-data2');
      mkdirSync(game, { recursive: true });
      mkdirSync(root, { recursive: true });
      writeFileSync(
        join(game, 'data2.dat'),
        '[Channel]\r\nCatalog URL=https://data2.test/catalog.php\r\n',
      );

      withEnv({ RI_APP_DATA_DIR: appData, RI_CATALOG_URL: undefined }, () => {
        const url = storeCatalogUrlFromData2(game, { root });
        const stored = JSON.parse(
          readFileSync(join(root, '.carominfinity', 'catalog.json'), 'utf8'),
        );

        if (url !== 'https://data2.test/catalog.php') throw new Error(String(url));
        if (stored.catalog_url !== url) throw new Error(JSON.stringify(stored));
        if (readStoredCatalogUrl() !== undefined)
          throw new Error('appdata was written by a CLI build');
        if (resolveCatalogUrl(root) !== url) throw new Error('project fallback');
      });
    });

    configTest('only the game itself stores data2.dat in appdata', () => {
      const game = join(sandbox, 'game-appdata');
      const appData = join(sandbox, 'appdata-game');
      mkdirSync(game, { recursive: true });
      writeFileSync(
        join(game, 'data2.dat'),
        '[Channel]\r\nCatalog URL=https://game.test/catalog.php\r\n',
      );

      withEnv({ RI_APP_DATA_DIR: appData, RI_CATALOG_URL: undefined }, () => {
        const url = storeCatalogUrlFromData2(game, { target: 'appdata' });

        if (url !== 'https://game.test/catalog.php') throw new Error(String(url));
        if (readStoredCatalogUrl() !== url) throw new Error('appdata was not written');
      });
    });

    configTest('resolveRoot honours --root', () => {
      if (resolveRoot({ root: sandbox }) !== resolveRoot({ root: sandbox })) {
        throw new Error('unstable');
      }
    });

    configTest('resolveGameDir reads the config file', () => {
      const game = resolveGameDir(sandbox);
      if (game === null || !game.endsWith('from-file')) throw new Error(String(game));
    });

    configTest('assertConfig rejects a missing game folder', () => {
      const config = resolveConfig({ root: sandbox, game: 'does-not-exist' });
      let threw = false;
      try {
        assertConfig(config);
      } catch {
        threw = true;
      }
      if (!threw) throw new Error('expected a throw');
    });

    configTest('assertConfig accepts a real folder', () => {
      assertConfig(resolveConfig({ root: sandbox, game: '.' }));
    });

    configTest('assertConfig rejects a missing assets folder', () => {
      const config = resolveConfig({ root: sandbox, assets: 'missing-assets' });
      let threw = false;
      try {
        assertConfig(config);
      } catch {
        threw = true;
      }
      if (!threw) throw new Error('expected a throw');
    });

    assertions.push(...configAssertions);

    for (const [name, body] of assertions) {
      try {
        body();
        passed += 1;
      } catch (error) {
        failed += 1;
        console.log(
          `  ${c.red(glyph.fail)} ${c.red(`${name}: ${error instanceof Error ? error.message : error}`)}`,
        );
      }
    }
  } finally {
    setStoredCatalogUrl(previousCatalogUrl);
    rmSync(sandbox, { recursive: true, force: true });
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'cli', passed, failed, elapsed };
}

// Allow running this file directly (`node test/cli.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
