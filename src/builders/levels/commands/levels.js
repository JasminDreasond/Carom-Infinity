import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { blogger, style, symbols } from '#utils/logger.js';
import {
  extractThumbnail,
  extractThumbnails,
  listLevels,
  setLevelThumbnail,
} from '#builders/levels/index.js';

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
 * Makes a safe file name stem out of a level name.
 *
 * @param {string} value Level name.
 * @returns {string} Safe file name stem.
 */
function slug(value) {
  const slugged = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return slugged.length > 0 ? slugged.slice(0, 60) : 'level';
}

/**
 * Default file name of one thumbnail.
 *
 * @param {{ index: number, name: string }} level Level summary.
 * @returns {string} File name.
 */
function thumbnailFileName(level) {
  return `${String(level.index + 1).padStart(3, '0')}-${slug(level.name)}.jpg`;
}

/**
 * Prints the level list as a readable table.
 *
 * @param {ReturnType<typeof listLevels>} levels Levels to print.
 * @returns {void}
 */
function printLevels(levels) {
  const rows = levels.map((level) => [
    String(level.index),
    String(level.number),
    level.name || '(untitled)',
    level.author || '—',
    String(level.brickCount),
    level.thumbnail === null
      ? '—'
      : `${level.thumbnail.width ?? '?'}x${level.thumbnail.height ?? '?'} (${level.thumbnail.bytes} B)`,
  ]);
  const headers = ['Index', '#', 'Name', 'Author', 'Bricks', 'Thumbnail'];
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index].length)),
  );

  /**
   * @param {string[]} row Cells to print.
   * @returns {void}
   */
  const printRow = (row) => {
    blogger.log(
      row
        .map((value, index) => value.padEnd(widths[index]))
        .join('  ')
        .trimEnd(),
    );
  };

  printRow(headers);
  printRow(widths.map((width) => '─'.repeat(width)));

  for (const row of rows) printRow(row);
}

/**
 * Extracts one or all thumbnails from a level file.
 *
 * @param {CliOptions} cli Parsed command line.
 * @param {string} input Absolute path to the level file.
 * @param {string} root Project root.
 * @returns {Promise<void>}
 */
async function extractCommand(cli, input, root) {
  const source = await readFile(input);
  const label = basename(input);
  const selector = cli.positionals[1];

  if (selector !== undefined) {
    const result = extractThumbnail(source, selector, label);
    const defaultName = thumbnailFileName(result.level);
    /** @type {string} */
    let destination;

    if (cli.out === undefined) {
      destination = resolve(root, defaultName);
    } else {
      const requested = resolve(root, cli.out);
      destination =
        cli.out.endsWith('/') || cli.out.endsWith('\\') || (await isDirectory(requested))
          ? join(requested, defaultName)
          : requested;
    }

    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, result.data);

    if (cli.json) {
      process.stdout.write(
        `${JSON.stringify(
          {
            index: result.level.index,
            number: result.level.number,
            name: result.level.name,
            file: destination,
            mime: result.mime,
            bytes: result.data.byteLength,
          },
          null,
          2,
        )}\n`,
      );
      return;
    }

    blogger.log(`${style.green(symbols.success)} Wrote ${style.gray(destination)}`);
    return;
  }

  const thumbnails = extractThumbnails(source, label);

  if (thumbnails.length === 0) {
    throw new Error(`${label} has no level thumbnails.`);
  }

  const directory = resolve(root, cli.out ?? `${basename(input, extname(input))}.thumbnails`);
  const written = [];

  await mkdir(directory, { recursive: true });

  for (const result of thumbnails) {
    const destination = join(directory, thumbnailFileName(result.level));

    await writeFile(destination, result.data);
    written.push({
      index: result.level.index,
      number: result.level.number,
      name: result.level.name,
      file: destination,
      mime: result.mime,
      bytes: result.data.byteLength,
    });
  }

  if (cli.json) {
    process.stdout.write(`${JSON.stringify(written, null, 2)}\n`);
    return;
  }

  for (const entry of written) {
    blogger.log(`${style.green(symbols.success)} Wrote ${style.gray(entry.file)}`);
  }
}

/**
 * Replaces the thumbnail of one level and writes the level file back.
 *
 * @param {CliOptions} cli Parsed command line.
 * @param {string} input Absolute path to the level file.
 * @param {string} root Project root.
 * @returns {Promise<void>}
 */
async function setThumbnailCommand(cli, input, root) {
  const selector = cli.positionals[1];
  const imagePath = cli.positionals[2];

  if (selector === undefined || imagePath === undefined) {
    throw new Error('levels set-thumbnail requires <file> <level> <image>.');
  }

  const image = await readFile(resolve(root, imagePath));
  const result = await setLevelThumbnail(await readFile(input), selector, image, {
    label: basename(input),
  });
  const destination = cli.out === undefined ? input : resolve(root, cli.out);

  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, result.buffer);

  if (cli.json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          file: destination,
          index: result.level.index,
          number: result.level.number,
          name: result.level.name,
          mime: result.mime,
          width: result.width,
          height: result.height,
        },
        null,
        2,
      )}\n`,
    );
    return;
  }

  blogger.log(
    `${style.green(symbols.success)} Updated level #${result.level.index} (${result.level.name || 'untitled'}) in ${style.gray(destination)}`,
  );
}

/**
 * Level editing tools: list levels, extract thumbnails and replace them.
 *
 * @param {CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the command finishes.
 */
export async function runLevels(cli) {
  const source = cli.positionals[0];

  if (source === undefined) {
    throw new Error(`levels ${cli.action} requires the path to a level file.`);
  }

  const root = cli.root ?? process.cwd();
  const input = resolve(root, source);

  if (await isDirectory(input)) {
    throw new Error(`levels expects a file, but ${input} is a directory.`);
  }

  if (cli.action === 'list' || cli.action === 'info') {
    const levels = listLevels(await readFile(input), basename(input));

    if (cli.json) {
      process.stdout.write(`${JSON.stringify(levels, null, 2)}\n`);
    } else {
      printLevels(levels);
    }

    return;
  }

  if (cli.action === 'set-thumbnail' || cli.action === 'update-thumbnail') {
    await setThumbnailCommand(cli, input, root);
    return;
  }

  await extractCommand(cli, input, root);
}
