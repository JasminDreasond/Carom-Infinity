#!/usr/bin/env node
/**
 * Exercises the failure modes the rest of the suite takes for granted.
 *
 * Three groups of cases, none of which needs a game installation:
 *
 * 1. **`--only`** — the builder selector in `src/builders/index.js` is the
 *    only way to run a subset of the pipeline, and nothing else exercises it.
 * 2. **I/O failures** — a read-only destination, a missing directory and a
 *    file where a directory belongs. The commands must fail with a useful
 *    message instead of a bare `EACCES`.
 * 3. **Concurrency** — two `extractGameData()` calls racing on the same
 *    destination must both succeed, which is what makes the cache safe to use
 *    from a watcher.
 *
 * @module test/robustness
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractGameData } from '../src/builders/utils/extract.js';
import { createZip } from '../src/builders/zip/zip-writer.js';
import { captureConsole } from './lib/console.mjs';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { cleanTemp, isTestFolder, tempDir } from './lib/temp.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/**
 * Asserts a condition.
 *
 * @param {unknown condition Condition to assert.
 * @param {string} message Message to throw.
 * @returns {void}
 */
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Runs the CLI and returns its combined output.
 *
 * @param {string[]} args Arguments to pass.
 * @param {NodeJS.ProcessEnv} [env] Extra environment variables.
 * @returns {{ status: number; output: string }} The result.
 */
function cli(args, env = {}) {
  try {
    const output = execFileSync(process.execPath, [CLI, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });

    return { status: 0, output };
  } catch (error) {
    const failure = /** @type {any} */ (error);
    return {
      status: failure.status ?? 1,
      output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
    };
  }
}

/**
 * Builds a throw-away install and the folders the CLI may write to.
 *
 * Everything lives under `root`, so a bug in the selector can never reach the
 * repository's own `dump/` or `extracted/`.
 *
 * @param {string} root Directory that receives the fixture.
 * @returns {{ args: string[] }} The arguments every run needs.
 */
function install(root) {
  const assets = join(root, 'assets');
  const dump = join(root, 'dump');
  const extracted = join(root, 'extracted');
  const game = join(root, 'game');

  mkdirSync(assets, { recursive: true });
  mkdirSync(game, { recursive: true });
  writeFileSync(join(assets, 'a.txt'), 'a');

  return {
    // `--game` is always explicit: without it the run would fall back to
    // `ricochet.config.json`, and a developer pointing it at a real
    // installation would make these checks depend on their machine.
    args: [
      '--game',
      game,
      '--assets',
      assets,
      '--dump',
      dump,
      '--extracted',
      extracted,
      '--no-color',
    ],
  };
}

/**
 * Builds a synthetic `data.dat` and the folder that holds it.
 *
 * @param {string} root Directory that receives the install.
 * @returns {{ gameDir: string; extractedDir: string }} The paths to use.
 */
function syntheticInstall(root) {
  const gameDir = join(root, 'game');
  mkdirSync(join(gameDir, 'Rounds'), { recursive: true });

  writeFileSync(join(gameDir, 'Stats.dat'), 'profile');
  writeFileSync(join(gameDir, 'Rounds', 'Level.RicochetI'), 'round');
  writeFileSync(
    join(gameDir, 'data.dat'),
    createZip([
      { name: 'Resources/a.txt', data: Buffer.from('a') },
      { name: 'Resources/b.txt', data: Buffer.from('b') },
    ]),
  );

  return { gameDir, extractedDir: join(root, 'extracted') };
}

export async function run() {
  const started = performance.now();
  printSection('robustness', '--only, I/O failures and concurrent extraction');

  const sandbox = tempDir('carom-robust-');
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  try {
    // ------------------------------------------------------- --only
    test('--only rejects an unknown builder and lists the valid ones', () => {
      const { args } = install(join(sandbox, 'only-unknown'));
      const { status, output } = cli(['--only', 'nope', ...args]);

      assert(status === 1, `exit ${status}`);
      assert(output.includes('Unknown builder(s): nope'), output);
      assert(output.includes('Valid names:'), output);
      assert(output.includes('sprites'), output);
    });

    test('--only= (empty) is rejected', () => {
      const { args } = install(join(sandbox, 'only-empty'));
      const { status, output } = cli(['--only=', ...args]);

      assert(status === 1, `exit ${status}`);
      assert(output.includes('at least one builder name'), output);
    });

    test('--only resolves an alias before running', () => {
      const { args } = install(join(sandbox, 'only-alias'));
      const { output } = cli(['--only', 'credits', ...args]);

      // The alias resolves to `misc`, so the banner names the canonical
      // builder. The run itself stops at the dump guard, before any builder.
      assert(!output.includes('Unknown builder'), output);
      assert(/tasks\s+misc/.test(output), output);
    });

    test('--only accepts a comma-separated list', () => {
      const { args } = install(join(sandbox, 'only-list'));
      const { output } = cli(['--only', 'misc,textures', ...args]);

      assert(!output.includes('Unknown builder'), output);
      assert(/tasks\s+misc, textures/.test(output), output);
    });

    // --------------------------------------------------- I/O failure
    test('a missing game directory fails with a hint', () => {
      const { status, output } = cli([
        '--game',
        join(sandbox, 'does-not-exist'),
        '--dump',
        join(sandbox, 'missing-dump'),
        '--extracted',
        join(sandbox, 'missing-extracted'),
        '--no-color',
      ]);

      assert(status === 1, `exit ${status}`);
      assert(output.includes('Game directory not found'), output);
    });

    test('a read-only destination fails without swallowing the error', async () => {
      if (isRoot) return;

      const { gameDir, extractedDir } = syntheticInstall(join(sandbox, 'readonly'));
      const readOnly = join(sandbox, 'readonly-dest');
      mkdirSync(readOnly, { recursive: true });
      chmodSync(readOnly, 0o500);

      try {
        let message = '';
        try {
          await captureConsole(() =>
            extractGameData({
              root: sandbox,
              gameDir,
              extractedDir: join(readOnly, 'extracted'),
              assetsDir: join(readOnly, 'extracted', 'assets'),
              gameOutDir: join(readOnly, 'extracted', 'game'),
            }),
          );
        } catch (error) {
          message = error instanceof Error ? error.message : String(error);
        }

        assert(message.length > 0, 'the write silently succeeded');
        assert(/EACCES|EPERM|permission/i.test(message), message);
      } finally {
        chmodSync(readOnly, 0o700);
        rmSync(extractedDir, { recursive: true, force: true });
      }
    });

    // ---------------------------------------------------- concurrency
    test('two extractions of the same install both succeed', async () => {
      const { gameDir, extractedDir } = syntheticInstall(join(sandbox, 'concurrent'));
      const config = {
        root: sandbox,
        gameDir,
        extractedDir,
        assetsDir: join(extractedDir, 'assets'),
        gameOutDir: join(extractedDir, 'game'),
      };

      const { result } = await captureConsole(() =>
        Promise.all([extractGameData(config), extractGameData(config)]),
      );
      const [first, second] = result;

      assert(first.assets === 2, `first = ${first.assets}`);
      assert(second.assets === 2, `second = ${second.assets}`);
      assert(existsSync(join(extractedDir, 'assets', 'Resources', 'a.txt')), 'missing asset');
    });

    test('a second extraction reuses the cache', async () => {
      const { gameDir, extractedDir } = syntheticInstall(join(sandbox, 'cached'));
      const config = {
        root: sandbox,
        gameDir,
        extractedDir,
        assetsDir: join(extractedDir, 'assets'),
        gameOutDir: join(extractedDir, 'game'),
      };

      const { result: again } = await captureConsole(async () => {
        await extractGameData(config);
        return extractGameData(config);
      });

      assert(again.cached === true, 'did not reuse the cache');
    });

    // ------------------------------------------------------- temp/
    test('isTestFolder recognises the scratch folders', () => {
      for (const name of [
        'sandbox',
        'sandbox-1234',
        'hash-99',
        'dump-guard-1',
        'types-2',
        'types-mods-2',
        'coverage',
      ]) {
        assert(isTestFolder(name), `${name} was not recognised`);
      }

      for (const name of ['notes', 'sandboxed', 'hashmap', 'src']) {
        assert(!isTestFolder(name), `${name} was wrongly matched`);
      }
    });

    test('cleanTemp removes the scratch folders and nothing else', () => {
      const root = tempDir('carom-temp-');

      try {
        for (const name of ['sandbox-1', 'hash-2', 'types-3', 'keep-me']) {
          mkdirSync(join(root, name));
          writeFileSync(join(root, name, 'file'), 'x');
        }

        const removed = cleanTemp(root).sort();

        assert(removed.join(',') === 'hash-2,sandbox-1,types-3', removed.join(','));
        assert(readdirSync(root).join(',') === 'keep-me', readdirSync(root).join(','));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });

    test('cleanTemp tolerates a missing folder', () => {
      assert(cleanTemp(join(sandbox, 'does-not-exist')).length === 0, 'removed something');
    });

    test('tempDir creates a folder outside the repository', () => {
      const directory = tempDir('carom-robust-temp-');

      assert(existsSync(directory), 'not created');
      assert(!directory.startsWith(ROOT), `${directory} is inside the repository`);
      assert(directory.includes('carom-robust-temp-'), directory);
    });
  } finally {
    // Every case has run.
  }

  let passed = 0;
  let failed = 0;

  for (const [name, body] of assertions) {
    try {
      await body();
      passed += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  ${c.red(glyph.fail)} ${c.red(`${name}: ${message}`)}`);
    }
  }

  rmSync(sandbox, { recursive: true, force: true });

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'robustness', passed, failed, elapsed };
}

// Allow running this file directly (`node test/robustness.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
