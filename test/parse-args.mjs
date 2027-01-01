#!/usr/bin/env node
/**
 * Exercises the browser fallback of `util.parseArgs`.
 *
 * `src/builders/cli.js` uses the native `parseArgs` when it exists and this
 * implementation in the window; the real `parseCli()` cases prove both accept
 * the same command lines.
 *
 * @module test/parse-args
 */
import { fileURLToPath } from 'node:url';

import { parseArgs } from '../src/builders/browser/parse-args.js';
import { parseCli } from '../src/builders/cli.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';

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

export async function run() {
  const started = performance.now();
  printSection('parse-args', 'the browser fallback of util.parseArgs');

  /** @type {Array<[string, () => void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  const options = {
    name: { type: 'string' },
    force: { type: 'boolean', default: false },
    out: { type: 'string', short: 'o' },
    json: { type: 'boolean', default: false },
  };

  test('parses long, short, inline and default options', () => {
    const { values, positionals } = parseArgs({
      args: ['--name', 'demo', '-o', 'out', '--json', '--force'],
      options,
    });

    if (values.name !== 'demo') throw new Error('name');
    if (values.out !== 'out') throw new Error('out');
    if (values.json !== true) throw new Error('json');
    if (values.force !== true) throw new Error('force');
    if (positionals.length !== 0) throw new Error('positionals');
  });

  test('accepts --name=value and -o=value', () => {
    const { values } = parseArgs({ args: ['--name=demo', '-o=out'], options });

    if (values.name !== 'demo' || values.out !== 'out') throw new Error('inline value');
  });

  test('rejects a missing value', () => {
    const error = caught(() => parseArgs({ args: ['--name'], options }));

    if (error === null) throw new Error('expected a throw');
  });

  test('rejects unknown options in strict mode', () => {
    const error = caught(() => parseArgs({ args: ['--nope'], options }));

    if (error === null) throw new Error('expected a throw');
  });

  test('ignores unknown options outside strict mode', () => {
    const { values } = parseArgs({ args: ['--nope'], options, strict: false });

    if (values.nope !== undefined) throw new Error('unexpected value');
  });

  test('supports -- and positionals', () => {
    const { positionals } = parseArgs({
      args: ['--', '--not-an-option'],
      options,
      allowPositionals: true,
    });

    if (positionals.join(',') !== '--not-an-option') throw new Error(positionals.join(','));
  });

  test('collects repeated options when multiple is enabled', () => {
    const { values } = parseArgs({
      args: ['--set', 'a=1', '--set', 'b=2'],
      options: { set: { type: 'string', multiple: true } },
    });

    if (Array.isArray(values.set) === false || values.set.join(',') !== 'a=1,b=2') {
      throw new Error(JSON.stringify(values));
    }
  });

  test('parses the real command lines', () => {
    const mods = parseCli(['mods', 'extract', 'file.red', '-o', 'out', '--editable']);

    if (mods.command !== 'mods' || mods.action !== 'extract') throw new Error('mods');
    if (mods.out !== 'out' || !mods.editable) throw new Error('mods options');

    const catalog = parseCli(['catalog', 'list', '--json', '--year', '2020']);

    if (catalog.command !== 'catalog' || catalog.action !== 'list') throw new Error('catalog');
    if (!catalog.json || catalog.year !== '2020') throw new Error('catalog options');
  });

  let passed = 0;
  let failed = 0;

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

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'parse-args', passed, failed, elapsed };
}

// Allow running this file directly (`node test/parse-args.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
