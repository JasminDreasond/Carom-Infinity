#!/usr/bin/env node
/**
 * Round-trips every `.red` mod through the `mods` CLI and asserts the archive
 * survives the trip.
 *
 *   mods extract <file.red> -o <sandbox>/mod --editable --force
 *   mods pack <sandbox>/mod -o <sandbox>/back.red --force
 *
 * `--editable` writes every Reflexive document as `<name>.<ext>.json` and
 * copies everything else verbatim; `mods pack` rebuilds the original entries
 * from the file names alone (there is no side-car manifest). The contract is
 * that **every entry of the repacked archive matches the original**: binaries
 * byte-for-byte, Reflexive documents after decoding (the container is a zlib
 * stream and no modern deflate level reproduces the 2007-era one bit for bit).
 *
 * The archives come from the configured installation and are never modified;
 * everything is written to `temp/sandbox/` and removed afterwards.
 *
 * @module test/roundtrip-mods
 */
import { readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findMods } from '../src/builders/mods/mods.js';
import { decodeReflexiveBuffer } from '../src/builders/mods/convert.js';
import { listZipEntries, readZipEntry, restoreZipSignature } from '../src/builders/zip/zip.js';
import { hashBuffer, shortHash } from '../src/builders/utils/hash.js';
import { createSandbox, disposeSandbox } from './lib/sandbox.mjs';
import {
  c,
  glyph,
  formatBytes,
  printSection,
  printField,
  printResult,
  createProgress,
} from './lib/report.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLI = join(ROOT, 'src/builders/index.js');

/**
 * @typedef {object} ArchiveEntry
 * @property {string} name
 * @property {Buffer} data
 */

/**
 * Reads every entry of a `.red` archive into memory, keyed by entry name.
 *
 * @param {string} file
 * @returns {Map<string, Buffer>}
 */
async function readArchive(file) {
  const buffer = readFileSync(file);
  restoreZipSignature(buffer);

  const entries = listZipEntries(buffer);

  return new Map(
    await Promise.all(
      entries.map(async (entry) => [entry.name, await readZipEntry(buffer, entry)]),
    ),
  );
}

/**
 * Compares two archives entry by entry.
 *
 * Entries are matched by name, not by position: the archive is a name-keyed
 * overlay, so the order the ZIP writer happens to use is not part of the
 * contract (and the manifest that used to preserve it is gone).
 *
 * Reflexive documents are compared **after decoding**: the container is a zlib
 * stream, and no modern deflate level reproduces the 2007-era one bit for bit
 * (the same caveat as `roundtrip-stats.mjs`). Every other entry must match
 * byte for byte.
 *
 * @param {Map<string, Buffer>} before
 * @param {Map<string, Buffer>} after
 * @returns {Promise<string | null>} A description of the first difference, or `null`.
 */
async function diffArchives(before, after) {
  if (before.size !== after.size) {
    return `entry count ${before.size} -> ${after.size}`;
  }

  for (const [name, original] of before) {
    const rebuilt = after.get(name);

    if (rebuilt === undefined) {
      return `missing entry "${name}"`;
    }

    if (original.equals(rebuilt)) continue;

    const originalText = decodeReflexiveBuffer(original);
    const rebuiltText = decodeReflexiveBuffer(rebuilt);

    if (originalText !== null && rebuiltText !== null && originalText.text === rebuiltText.text) {
      continue;
    }

    const left = shortHash(await hashBuffer(original));
    const right = shortHash(await hashBuffer(rebuilt));
    return `entry "${name}": ${original.length} -> ${rebuilt.length} bytes (${left} != ${right})`;
  }

  return null;
}

/**
 * @param {string} file
 * @param {string} workDir
 * @returns {{ ok: true } | { ok: false; error: string }}
 */
function roundTrip(file, workDir) {
  const dir = join(workDir, 'mod');
  const out = join(workDir, 'back.red');

  rmSync(dir, { recursive: true, force: true });
  rmSync(out, { force: true });

  try {
    execFileSync('node', [CLI, 'mods', 'extract', file, '-o', dir, '--editable', '--force'], {
      stdio: 'ignore',
    });
    execFileSync('node', [CLI, 'mods', 'pack', dir, '-o', out, '--force'], { stdio: 'ignore' });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  return { ok: true, out };
}

export async function run() {
  const started = performance.now();
  printSection('mods', 'extract --editable → pack round-trip of every .red archive');

  /** @type {import('./lib/sandbox.mjs').Sandbox} */
  let sandbox;

  try {
    sandbox = await createSandbox({ mods: false });
  } catch (error) {
    console.log(`  ${c.red(glyph.fail)} ${c.red(error.message)}`);
    return { title: 'mods', passed: 0, failed: 1, elapsed: 0 };
  }

  try {
    const archives = findMods(sandbox.config.gameDir);

    if (archives.length === 0) {
      console.log(`  ${c.red(glyph.fail)} ${c.red('No .red archives found in the game folder')}`);
      return { title: 'mods', passed: 0, failed: 1, elapsed: 0 };
    }

    const progress = createProgress(archives.length);

    let passed = 0;
    let failed = 0;
    let bytes = 0;
    let entries = 0;
    /** @type {string[]} */
    const failures = [];

    for (const [index, file] of archives.entries()) {
      const label = relative(sandbox.config.gameDir, file);
      progress.tick(index + 1, label);

      const original = readFileSync(file);
      bytes += original.length;

      const result = roundTrip(file, sandbox.root);

      if (!result.ok) {
        failed += 1;
        failures.push(`${label}: ${result.error}`);
        continue;
      }

      try {
        const before = await readArchive(file);
        const difference = await diffArchives(before, await readArchive(result.out));

        if (difference !== null) {
          failed += 1;
          failures.push(`${label}: ${difference}`);
          continue;
        }

        passed += 1;
        entries += before.size;
      } catch (error) {
        failed += 1;
        failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    progress.clear();

    for (const failure of failures) {
      console.log(`  ${c.red(glyph.fail)} ${c.red(failure)}`);
    }

    const elapsed = performance.now() - started;
    printField('archives', `${archives.length} file(s)`);
    printField('entries', `${entries} file(s) compared`);
    printField('size', formatBytes(bytes));
    printResult({ passed, failed, elapsed });

    return { title: 'mods', passed, failed, elapsed };
  } finally {
    await disposeSandbox();
  }
}

// Allow running this file directly (`node test/roundtrip-mods.mjs`).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await run();
  process.exit(result.failed > 0 ? 1 : 0);
}
