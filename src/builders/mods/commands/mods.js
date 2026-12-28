import { mkdtemp, rm, stat } from 'node:fs/promises';
import { formatBytes as formatByteParts } from 'tiny-essentials/basics/simpleMath';
import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';

import { resolveGameDir, resolveRoot } from '#builders/config.js';
import { mlogger, style, symbols } from '#utils/logger.js';
import { extractMod, findMods, packMod, readMod } from '#builders/mods/mods.js';
import { checkModTypes, validateModDirectory } from '#builders/mods/typecheck.js';
import { supportsTypecheck } from '#builders/utils/typecheck.js';

/**
 * The parsed command line.
 *
 * @typedef {import('#builders/cli.js').CliOptions} CliOptions
 */

/**
 * Formats a byte count.
 *
 * @param {number} bytes Byte count.
 * @returns {string} Human readable size.
 */
function formatBytes(bytes) {
  const formatted = formatByteParts(bytes, 1);

  return formatted.value === null || formatted.unit === null
    ? `${bytes} B`
    : `${formatted.value} ${formatted.unit}`;
}

/**
 * Removes the extension from a path.
 *
 * @param {string} value File name.
 * @returns {string} `value` without its extension.
 */
function stripExtension(value) {
  const ext = extname(value);
  return ext.length > 0 ? value.slice(0, -ext.length) : value;
}

/**
 * Type-checks an editable mod folder and throws when a document is invalid.
 *
 * `extract` and `pack` both work on a folder the user owns, so the check runs
 * on a copy (see {@link validateModDirectory}) and never mutates it. A failure
 * aborts the command before the output file is written, which is what keeps a
 * corrupted document from reaching the game.
 *
 * @param {string} dir Folder that holds the editable mod.
 * @param {CliOptions} cli The parsed command line.
 * @param {string} label Name used in the error message.
 * @returns {void}
 * @throws {Error} When a document does not match its interface.
 */
function validateOrThrow(dir, cli, label) {
  if (!supportsTypecheck()) {
    mlogger.log(
      `${style.yellow(symbols.warning)} ${label}: skipping the type check (TypeScript is not available in this environment).`,
    );
    return;
  }

  const root = cli.root ?? process.cwd();
  const result = validateModDirectory(dir, {
    typesDir: join(root, 'src/types'),
    cwd: root,
  });

  if (result.errors.length === 0) return;

  for (const line of result.errors) {
    mlogger.error(`  ${style.red(symbols.error)} ${style.red(line)}`);
  }

  throw new Error(`${label}: ${result.errors.length} type error(s).`);
}

/**
 * Dispatches a `mods` sub-command.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 */
export async function runMods(cli) {
  if (cli.action === 'list') return listMods(cli);
  if (cli.action === 'extract') return extractModCommand(cli);
  if (cli.action === 'check') return checkModsCommand(cli);
  return packModCommand(cli);
}

/**
 * Picks the directory `mods list` should scan.
 *
 * Falls back to the configured game folder so `mods list` works with no
 * arguments once `ricochet.config.json` points at an installation.
 *
 * @param {CliOptions} cli The parsed command line.
 * @param {string} root Project root.
 * @returns {string} Directory to scan.
 */
function resolveListDir(cli, root) {
  const positional = cli.positionals[0];
  if (positional !== undefined) return resolve(root, positional);

  return resolveGameDir(root) ?? root;
}

/**
 * Lists the `.red` files in a folder.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When the target directory cannot be read.
 */
async function listMods(cli) {
  const dir = resolveListDir(cli, resolveRoot(cli));
  const files = findMods(dir);

  if (files.length === 0) {
    mlogger.log(`${style.yellow(symbols.warning)} No .red files found in ${style.gray(dir)}`);
    return;
  }

  /**
   * Rows to print.
   *
   * @type {Array<{ file: string; name: string; entries: number; bytes: number; error?: string }>}
   */
  const rows = [];

  for (const file of files) {
    try {
      const mod = await readMod(file);
      rows.push({
        file: basename(file),
        name: mod.name,
        entries: mod.entries.length,
        bytes: mod.bytes,
      });
    } catch (error) {
      rows.push({
        file: basename(file),
        name: basename(file, extname(file)),
        entries: 0,
        bytes: 0,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (cli.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }

  const width = Math.min(60, Math.max(...rows.map((row) => row.file.length)));

  for (const row of rows) {
    if (row.error !== undefined) {
      mlogger.log(
        `  ${style.red(symbols.error)} ${style.bold(row.file.padEnd(width))}  ${style.red(`unreadable: ${row.error}`)}`,
      );
      continue;
    }
    mlogger.log(
      `  ${style.cyan(symbols.bullet)} ${style.bold(row.file.padEnd(width))}  ${style.white(String(row.entries).padStart(4))} files  ${style.gray(formatBytes(row.bytes).padStart(10))}`,
    );
  }

  mlogger.log(
    `\n${style.green(symbols.success)} ${style.bold(rows.length)} mod(s) in ${style.gray(dir)}`,
  );
}

/**
 * Extracts a `.red` archive.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When the archive path is missing or the target exists.
 */
async function extractModCommand(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error('mods extract requires the path to a .red file.');
  }

  const file = resolve(cli.root ?? process.cwd(), source);
  const target = resolve(cli.root ?? process.cwd(), cli.out ?? stripExtension(basename(file)));

  if (!cli.force && (await stat(target).catch(() => null)) !== null) {
    throw new Error(`Refusing to overwrite ${target} (pass --force).`);
  }

  const files = await extractMod(file, target, { editable: cli.editable === true });
  const suffix = cli.editable === true ? ' (editable)' : '';
  mlogger.log(
    `${style.green(symbols.success)} Extracted ${style.bold(files)} file(s) to ${style.gray(target)}${suffix}`,
  );

  if (cli.editable === true) {
    validateOrThrow(target, cli, basename(file));
  }
}

/**
 * Packs a folder into a `.red` archive.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When the source directory is missing or the target exists.
 */
async function packModCommand(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error('mods pack requires the path to a directory.');
  }

  if (cli.compression !== undefined && !['stored', 'deflate'].includes(cli.compression)) {
    throw new Error(`Unknown --compression value: ${cli.compression} (use stored or deflate).`);
  }

  const dir = resolve(cli.root ?? process.cwd(), source);
  const target = resolve(cli.root ?? process.cwd(), cli.out ?? `${basename(dir)}.red`);

  if (!cli.force && (await stat(target).catch(() => null)) !== null) {
    throw new Error(`Refusing to overwrite ${target} (pass --force).`);
  }

  // Refuse to build an archive the game cannot load. The check runs on a copy,
  // so a broken document never reaches the output file.
  validateOrThrow(dir, cli, basename(dir));

  const result = await packMod(dir, target, {
    compression: /** @type {'stored' | 'deflate'} */ (cli.compression ?? 'stored'),
  });

  mlogger.log(
    `${style.green(symbols.success)} Packed ${style.bold(result.files)} file(s) (${formatBytes(result.bytes)}) into ${style.gray(basename(target))}`,
  );
}

/**
 * Expands the positional arguments into a list of `.red` files.
 *
 * A directory is walked recursively, so `mods check .` works from the game
 * folder. Everything is de-duplicated and sorted, which keeps the output stable
 * no matter how many times a file is reachable.
 *
 * @param {string} root Project root.
 * @param {string[]} positionals Files or directories to expand.
 * @returns {string[]} Absolute paths, sorted.
 */
function resolveModArchives(root, positionals) {
  /**
   * Absolute paths collected so far.
   *
   * @type {Set<string>}
   */
  const archives = new Set();

  for (const positional of positionals) {
    const target = resolve(root, positional);

    if (statSync(target, { throwIfNoEntry: false })?.isDirectory() === true) {
      for (const file of findMods(target)) archives.add(file);
      continue;
    }

    archives.add(target);
  }

  return [...archives].sort();
}

/**
 * Type-checks every `.red` passed on the command line against `src/types/`.
 *
 * A directory is walked recursively, so `mods check .` works from the game
 * folder. Each archive is unpacked into a throw-away folder with the same
 * `mods extract --editable` pipeline, so what is checked is exactly what the
 * game would load.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>}
 * @throws {Error} When no archive is given or one of them cannot be read.
 */
async function checkModsCommand(cli) {
  if (!supportsTypecheck()) {
    throw new Error(
      'mods check needs the TypeScript compiler and is only available in the Node.js CLI.',
    );
  }

  if (cli.positionals.length === 0) {
    throw new Error('mods check requires at least one .red file or directory.');
  }

  const root = cli.root ?? process.cwd();
  const archives = resolveModArchives(root, cli.positionals);

  if (archives.length === 0) {
    throw new Error('mods check found no .red file to check.');
  }

  const workDir = await mkdtemp(join(tmpdir(), 'carom-mod-check-'));

  /**
   * One message per type error.
   *
   * @type {string[]}
   */
  const failures = [];
  /**
   * Number of documents per interface.
   *
   * @type {Map<string, number>}
   */
  const counts = new Map();
  let checked = 0;
  let files = 0;

  try {
    for (const [index, archive] of archives.entries()) {
      const target = join(workDir, String(index));

      try {
        await extractMod(archive, target, { editable: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`${basename(archive)}: ${message}`);
        continue;
      }

      const result = checkModTypes(target, {
        outDir: join(workDir, `.types-${index}`),
        typesDir: resolve(root, 'src/types'),
        cwd: root,
      });

      checked += 1;
      files += result.files;

      for (const group of result.groups) {
        counts.set(group.type, (counts.get(group.type) ?? 0) + group.count);
      }

      for (const line of result.errors) {
        failures.push(`${basename(archive)}: ${line}`);
      }
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }

  for (const failure of failures) {
    mlogger.error(`  ${style.red(symbols.error)} ${style.red(failure)}`);
  }

  if (failures.length > 0) {
    throw new Error(`${failures.length} type error(s) in ${checked} mod(s).`);
  }

  reportTypeCounts(counts);

  mlogger.log(
    `${style.green(symbols.success)} ${style.bold(String(checked))} mod(s), ` +
      `${style.bold(String(files))} document(s) match src/types.`,
  );
}

/**
 * Prints how many documents of each interface were validated.
 *
 * @param {Map<string, number>} counts TypeScript type -> number of documents.
 * @returns {void}
 */
function reportTypeCounts(counts) {
  if (counts.size === 0) return;

  const rows = [...counts].sort(([a], [b]) => a.localeCompare(b));
  const width = Math.max(...rows.map(([type]) => type.length));

  for (const [type, count] of rows) {
    mlogger.log(`  ${style.gray(type.padEnd(width))}  ${style.white(String(count))}`);
  }
}
