import { stat, readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, resolve, basename, dirname } from 'node:path';

import { blogger, style, symbols } from '#utils/logger.js';
import { walkFiles } from '#builders/utils/fs-utils.js';
import { isScc, parseScc } from '#builders/utils/scc.js';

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
 * Expands the CLI path into the list of `.scc` files it points at.
 *
 * @param {string} target Absolute file or directory path.
 * @returns {Promise<string[]>} The `.scc` files the target expands to.
 */
async function collectFiles(target) {
  if (!(await isDirectory(target))) return [target];

  return walkFiles(target).filter((file) => extname(file).toLowerCase() === '.scc');
}

/**
 * Decodes one or more `vssver2.scc` files and prints (or writes) the result.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the report is printed or written.
 * @throws {Error} When the path is missing or no `.scc` file can be decoded.
 */
export async function runScc(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error('scc requires the path to a .scc file or folder.');
  }

  const target = resolve(cli.root ?? process.cwd(), source);
  const files = await collectFiles(target);

  if (files.length === 0) {
    throw new Error(
      `No .scc files found in ${target}. Not every edition of the game ships the ` +
        'vssver2.scc source-control indexes, so this is expected on some builds.',
    );
  }

  /**
   * Decoded files, keyed by name or path.
   *
   * @type {Record<string, unknown>}
   */
  const output = {};

  for (const file of files) {
    const buffer = await readFile(file);

    if (!isScc(buffer)) {
      throw new Error(`Not a Visual SourceSafe .scc file: ${file}`);
    }

    const key = files.length === 1 && !(await isDirectory(target)) ? basename(file) : file;
    output[key] = parseScc(buffer);
  }

  const payload = files.length === 1 ? Object.values(output)[0] : output;
  const json = JSON.stringify(payload, null, 2);

  if (cli.out !== undefined) {
    const destination = resolve(cli.root ?? process.cwd(), cli.out);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, `${json}\n`, 'utf8');
    blogger.log(
      `${style.green(symbols.success)} Wrote ${style.bold(String(files.length))} .scc file(s) to ${style.gray(destination)}`,
    );
    return;
  }

  console.log(json);
}
