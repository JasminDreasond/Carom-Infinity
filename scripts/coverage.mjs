#!/usr/bin/env node
/**
 * Runs the suite with V8 coverage and enforces a threshold.
 *
 * `npm test` proves the code works; this proves it is still *reached*. It runs
 * the same `test/run-all.mjs` with `NODE_V8_COVERAGE` pointed at a throw-away
 * folder, aggregates the per-line counts of every process (the round-trip
 * checks spawn the CLI once per file) and fails when a file or the project as a
 * whole drops below the threshold.
 *
 * ```sh
 * npm run test:coverage
 * npm run test:coverage -- --min=80
 * npm run test:coverage -- --json
 * ```
 *
 * The thresholds live in {@link DEFAULTS}. They are deliberately a little below
 * the numbers in `docs/test-report.md` so a new branch does not fail the build
 * on its own; the report is the target, this is the floor.
 *
 * @module scripts/coverage
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

/** Minimum coverage, in percent. */
const DEFAULTS = Object.freeze({
  total: 75,
  api: 85,
  data: 85,
  builders: 70,
});

/**
 * Reads `--flag=value` from the command line.
 *
 * @param {string} name Flag name, without the dashes.
 * @param {string[]} argv Arguments to read.
 * @returns {string | undefined} The value, when present.
 */
function flag(name, argv) {
  const prefix = `--${name}=`;
  const match = argv.find((argument) => argument.startsWith(prefix));
  return match === undefined ? undefined : match.slice(prefix.length);
}

/**
 * Returns the line starts of a file.
 *
 * @param {string} source File contents.
 * @returns {number[]} Offset of the first byte of every line.
 */
function lineStarts(source) {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

/**
 * Finds the line that contains an offset.
 *
 * @param {number[]} starts Line starts.
 * @param {number} offset Byte offset.
 * @returns {number} Zero-based line number.
 */
function lineOf(starts, offset) {
  let low = 0;
  let high = starts.length - 1;

  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle] <= offset) low = middle;
    else high = middle - 1;
  }

  return low;
}

/**
 * Merges the coverage of every process into a per-file line count.
 *
 * @param {string} directory Folder that holds the V8 coverage files.
 * @returns {Map<string, { lines: string[]; counts: Map<number, number> }>} Counts per file.
 */
function aggregate(directory) {
  /** @type {Map<string, { lines: string[]; counts: Map<number, number> }>} */
  const files = new Map();

  for (const name of readdirSync(directory)) {
    if (!name.endsWith('.json')) continue;

    /** @type {any} */
    let report;
    try {
      report = JSON.parse(readFileSync(join(directory, name), 'utf8'));
    } catch {
      continue;
    }

    for (const script of report.result) {
      if (typeof script.url !== 'string' || !script.url.startsWith('file://')) continue;

      const path = decodeURIComponent(script.url.slice(7));
      if (!path.startsWith(SRC) || !path.endsWith('.js')) continue;

      let entry = files.get(path);

      if (entry === undefined) {
        entry = { lines: readFileSync(path, 'utf8').split('\n'), counts: new Map() };
        files.set(path, entry);
      }

      const starts = lineStarts(entry.lines.join('\n'));

      /** @type {Array<{ startOffset: number; endOffset: number; count: number }>} */
      const ranges = [];
      for (const fn of script.functions) ranges.push(...fn.ranges);
      ranges.sort((a, b) => b.endOffset - b.startOffset - (a.endOffset - a.startOffset));

      /** @type {Map<number, number>} */
      const local = new Map();

      for (const range of ranges) {
        const first = lineOf(starts, range.startOffset);
        const last = lineOf(starts, range.endOffset);
        for (let line = first; line <= last; line += 1) local.set(line, range.count);
      }

      for (const [line, count] of local) {
        entry.counts.set(line, Math.max(entry.counts.get(line) ?? 0, count));
      }
    }
  }

  return files;
}

/**
 * Counts the executable lines of a file.
 *
 * @param {{ lines: string[]; counts: Map<number, number> }} entry Coverage entry.
 * @returns {{ total: number; covered: number }} The counts.
 */
function measure(entry) {
  let total = 0;
  let covered = 0;

  for (let index = 0; index < entry.lines.length; index += 1) {
    const line = entry.lines[index].trim();
    if (line === '' || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) {
      continue;
    }

    total += 1;
    if ((entry.counts.get(index) ?? 0) > 0) covered += 1;
  }

  return { total, covered };
}

/**
 * Runs the suite with coverage enabled.
 *
 * @param {string} directory Folder that receives the V8 coverage files.
 * @returns {Promise<number>} The exit code of the suite.
 */
function runSuite(directory) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [join(ROOT, 'test/run-all.mjs'), '--quiet'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, NODE_V8_COVERAGE: directory },
    });

    child.on('exit', (code) => resolvePromise(code ?? 1));
  });
}

/**
 * Formats a percentage.
 *
 * @param {number} value Value in `[0, 100]`.
 * @returns {string} The percentage, right aligned.
 */
function percent(value) {
  return `${value.toFixed(1).padStart(5)}%`;
}

async function main() {
  const argv = process.argv.slice(2);
  const minimum = Number(flag('min', argv) ?? DEFAULTS.total);
  const asJson = argv.includes('--json');
  const directory = mkdtempSync(join(tmpdir(), 'carom-coverage-'));

  try {
    const status = await runSuite(directory);
    const files = aggregate(directory);

    if (files.size === 0) {
      console.error('coverage: the suite did not report any file under src/.');
      return 1;
    }

    /** @type {Array<{ file: string; total: number; covered: number; pct: number }>} */
    const rows = [];

    for (const [file, entry] of files) {
      const { total, covered } = measure(entry);
      rows.push({
        file: relative(ROOT, file),
        total,
        covered,
        pct: total === 0 ? 100 : (covered / total) * 100,
      });
    }

    rows.sort((a, b) => a.pct - b.pct);

    const totals = rows.reduce(
      (accumulator, row) => ({
        total: accumulator.total + row.total,
        covered: accumulator.covered + row.covered,
      }),
      { total: 0, covered: 0 },
    );

    const byFolder = new Map();
    for (const row of rows) {
      const folder = row.file.split('/')[1] ?? 'src';
      const group = byFolder.get(folder) ?? { total: 0, covered: 0 };
      group.total += row.total;
      group.covered += row.covered;
      byFolder.set(folder, group);
    }

    const total = (totals.covered / totals.total) * 100;

    if (asJson) {
      console.log(
        JSON.stringify(
          {
            total: { ...totals, pct: total, min: minimum },
            folders: Object.fromEntries(
              [...byFolder].map(([name, group]) => [
                name,
                { ...group, pct: (group.covered / group.total) * 100 },
              ]),
            ),
            files: rows,
          },
          null,
          2,
        ),
      );
    } else {
      for (const row of rows) {
        if (row.pct >= minimum) continue;
        console.log(`  ${percent(row.pct)}  ${row.file}`);
      }

      console.log('');

      for (const [name, group] of [...byFolder].sort()) {
        const pct = (group.covered / group.total) * 100;
        console.log(`  ${name.padEnd(12)} ${percent(pct)}  ${group.covered}/${group.total}`);
      }

      console.log(`\n  ${'total'.padEnd(12)} ${percent(total)}  ${totals.covered}/${totals.total}`);
    }

    const failed = [];

    if (total < minimum) failed.push(`total ${total.toFixed(1)}% < ${minimum}%`);

    for (const [name, group] of byFolder) {
      const floor = DEFAULTS[name];
      if (floor === undefined) continue;

      const pct = (group.covered / group.total) * 100;
      if (pct < floor) failed.push(`${name} ${pct.toFixed(1)}% < ${floor}%`);
    }

    if (failed.length > 0) {
      console.error(`\ncoverage: ${failed.join(', ')}`);
      return 1;
    }

    if (status !== 0) {
      console.error('\ncoverage: the test suite failed.');
      return status;
    }

    return 0;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
