#!/usr/bin/env node
/**
 * Exercises the guard that protects `npm run dev` and `tauri dev`.
 *
 * @module test/dev-guard
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateDevEnvironment } from '../scripts/dev-guard.mjs';
import { hashFile } from '../src/builders/utils/hash.js';
import { c, glyph, printResult, printSection } from './lib/report.mjs';
import { tempDir } from './lib/temp.mjs';

/**
 * Creates a minimal valid development tree.
 *
 * @param {string} root Folder to populate.
 * @returns {Promise<void>}
 */
async function fixture(root) {
  const assets = join(root, 'extracted', 'assets');
  const data = join(root, 'dump', 'data');
  const output = join(root, 'dump', 'assets');

  mkdirSync(assets, { recursive: true });
  mkdirSync(data, { recursive: true });
  mkdirSync(output, { recursive: true });

  const file = join(assets, 'hello.txt');
  const contents = 'hello';

  writeFileSync(file, contents);
  writeFileSync(join(data, 'manifest.json'), '{}');
  writeFileSync(join(output, 'hello.txt'), contents);
  writeFileSync(
    join(root, 'dump', 'hash.json'),
    JSON.stringify({
      algorithm: 'sha256',
      count: 1,
      files: [{ file: 'hello.txt', hash: await hashFile(file), size: contents.length }],
    }),
  );
}

export async function run() {
  const started = performance.now();
  printSection('dev-guard', 'the development server requires a validated dump');

  const root = tempDir('carom-dev-guard-');

  /** @type {Array<[string, () => Promise<void> | void]>} */
  const assertions = [];
  const test = (name, body) => assertions.push([name, body]);

  await fixture(root);

  test('accepts a complete dump', async () => {
    const report = await validateDevEnvironment(root);
    if (!report.ok) throw new Error(report.errors.join('; '));
    if (report.files !== 1) throw new Error(`files = ${report.files}`);
  });

  test('rejects a modified extracted file', async () => {
    writeFileSync(join(root, 'extracted', 'assets', 'hello.txt'), 'changed');
    const report = await validateDevEnvironment(root);
    if (report.ok) throw new Error('tampered file was accepted');
  });

  test('rejects an extra extracted file', async () => {
    await fixture(join(root, 'extra'));
    writeFileSync(join(root, 'extra', 'extracted', 'assets', 'extra.txt'), 'extra');
    const report = await validateDevEnvironment(join(root, 'extra'));
    if (report.ok) throw new Error('extra file was accepted');
  });

  test('rejects a missing dump', async () => {
    const report = await validateDevEnvironment(join(root, 'missing'));
    if (report.ok) throw new Error('missing folders were accepted');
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
    rmSync(root, { recursive: true, force: true });
  }

  const elapsed = performance.now() - started;
  printResult({ passed, failed, elapsed });

  return { title: 'dev-guard', passed, failed, elapsed };
}

// Allow running this file directly (`node test/dev-guard.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
