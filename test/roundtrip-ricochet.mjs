#!/usr/bin/env node
/**
 * Round-trips every level file through the `ricochet` CLI and asserts the
 * re-encoded bytes are identical to the source.
 *
 *   ricochet decode <file> -o temp/rt/out.json
 *   ricochet encode temp/rt/out.json -o temp/rt/back.bin --no-compress
 *
 * The `.Ricochet*` files ship as plain text, so a correct codec must reproduce
 * them byte-for-byte. Reads from `extracted/`, writes to `temp/`.
 *
 * @module test/roundtrip-ricochet
 */
import { readFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');
const ROUNDS = join(ROOT, 'extracted/assets/Resources/Rounds');
const SANDBOX = join(ROOT, 'temp/rt-ricochet');

const LEVEL_EXTENSIONS = ['.ricocheti', '.ricochet', '.ricochetlw'];

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function main() {
  let entries;
  try {
    entries = readdirSync(ROUNDS, { withFileTypes: true });
  } catch {
    console.error(`No level files found in ${ROUNDS}`);
    process.exit(1);
  }
  if (entries.length === 0) {
    console.error(`No level files found in ${ROUNDS}`);
    process.exit(1);
  }

  rmSync(SANDBOX, { recursive: true, force: true });
  mkdirSync(SANDBOX, { recursive: true });

  const files = walk(ROUNDS).filter((file) =>
    LEVEL_EXTENSIONS.some((ext) => file.toLowerCase().endsWith(ext)),
  );

  const jsonPath = join(SANDBOX, 'out.json');
  const backPath = join(SANDBOX, 'back.bin');

  let pass = 0;
  let fail = 0;

  for (const file of files) {
    const original = readFileSync(file);
    try {
      execFileSync('node', [CLI, 'ricochet', 'decode', file, '-o', jsonPath], { stdio: 'ignore' });
      execFileSync(
        'node',
        [CLI, 'ricochet', 'encode', jsonPath, '-o', backPath, '--no-compress'],
        { stdio: 'ignore' },
      );

      const back = readFileSync(backPath);
      if (original.equals(back)) {
        pass += 1;
      } else {
        fail += 1;
        const n = Math.min(original.length, back.length);
        let i = 0;
        while (i < n && original[i] === back[i]) i += 1;
        console.log(`FAIL ${relative(ROUNDS, file)} @${i} (${original.length}->${back.length})`);
      }
    } catch (error) {
      fail += 1;
      console.log(`ERROR ${relative(ROUNDS, file)}: ${error.message}`);
    }
  }

  console.log(`\nricochet: ${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
}

main();
