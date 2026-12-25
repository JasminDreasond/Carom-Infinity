import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';

import { blogger, style, symbols } from '#utils/logger.js';
import { isLevelsets, jsonToLevelsets, levelsetsToJson } from '#builders/utils/levelsets.js';

/**
 * The parsed command line.
 *
 * @typedef {import('#builders/cli.js').CliOptions} CliOptions
 */

/**
 * Checks whether a path points at a directory.
 *
 * @param {string} target Path to inspect.
 * @returns {Promise<boolean>} `true` when `target` is a directory.
 */
async function isDirectory(target) {
  const stats = await stat(target).catch(() => null);
  return stats !== null && stats.isDirectory();
}

/**
 * Swaps the extension of `file` for `extension` (which must include the dot).
 *
 * @param {string} file File name to rewrite.
 * @param {string} extension New extension, including the dot.
 * @returns {string} The file name with the new extension.
 */
function withExtension(file, extension) {
  const current = extname(file);
  const base = current.length > 0 ? file.slice(0, -current.length) : file;
  return `${base}${extension}`;
}

/**
 * Converts a `Levelsets.dat` cache into JSON, or a JSON cache back into the
 * binary `Levelsets.dat` format.
 *
 * The command is intentionally standalone: it is not part of the build pipeline
 * and never runs unless the `levelsets` sub-command is invoked explicitly.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the file is written.
 * @throws {Error} When the input path is missing or the file is invalid.
 */
export async function runLevelsets(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error(`levelsets ${cli.action} requires the path to a file.`);
  }

  const root = cli.root ?? process.cwd();
  const input = resolve(root, source);

  if (await isDirectory(input)) {
    throw new Error(`levelsets expects a file, but ${input} is a directory.`);
  }

  if (cli.action === 'decode') {
    await decodeCommand(cli, input, root);
    return;
  }

  await encodeCommand(cli, input, root);
}

/**
 * `levelsets decode <file.dat>` — writes the JSON representation of a cache.
 *
 * @param {CliOptions} cli The parsed command line.
 * @param {string} input Absolute path to the `.dat` file.
 * @param {string} root Project root, used to resolve `--out`.
 * @returns {Promise<void>}
 */
async function decodeCommand(cli, input, root) {
  const buffer = await readFile(input);

  if (!isLevelsets(buffer)) {
    throw new Error(`${input} is not a valid Levelsets.dat container.`);
  }

  const json = levelsetsToJson(buffer, { coerce: false });
  const serialized = `${JSON.stringify(json, null, 2)}\n`;

  if (cli.out !== undefined) {
    const destination = resolve(root, cli.out);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, serialized, 'utf8');
    blogger.log(`${style.green(symbols.success)} Wrote ${style.gray(destination)}`);
    return;
  }

  process.stdout.write(serialized);
}

/**
 * `levelsets encode <file.json>` — rebuilds a binary `Levelsets.dat` from JSON.
 *
 * @param {CliOptions} cli The parsed command line.
 * @param {string} input Absolute path to the `.json` file.
 * @param {string} root Project root, used to resolve `--out`.
 * @returns {Promise<void>}
 */
async function encodeCommand(cli, input, root) {
  let json;
  try {
    json = JSON.parse(await readFile(input, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not read ${basename(input)} as JSON: ${message}`);
  }

  const buffer = jsonToLevelsets(json);
  const destination = resolve(root, cli.out ?? withExtension(input, '.dat'));

  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, buffer);

  blogger.log(`${style.green(symbols.success)} Wrote ${style.gray(destination)}`);
}
