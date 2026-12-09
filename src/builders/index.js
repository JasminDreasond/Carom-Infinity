#!/usr/bin/env node
import { mkdir, rm } from 'node:fs/promises';
import { extname, join, relative } from 'node:path';

import {
  alogger,
  blogger,
  logBanner,
  logDivider,
  logError,
  logField,
  logInfo,
  logStep,
  logSummary,
  style,
  symbols,
} from '../logger.js';
import { parseCli, USAGE, LEGAL_NOTICE } from './cli.js';
import { resolveConfig, assertConfig } from './config.js';
import { extractGameData } from './utils/extract.js';
import { runMods } from './mods/commands/mods.js';
import { runScc } from './scc/commands/scc.js';
import { runStats } from './stats/commands/stats.js';
import { runRicochet } from './ricochet/commands/ricochet.js';
import { buildSprites } from './json/sprites.js';
import { buildBrickStyles } from './json/brick-styles.js';
import { buildBackgrounds } from './json/backgrounds.js';
import { buildPowerUps } from './json/powerups.js';
import { buildShips } from './json/ships.js';
import { buildQuestsAndLevels } from './json/levels.js';
import { copyAudioAndFonts } from './json/audio.js';
import { buildFonts } from './json/fonts.js';
import { buildMovies } from './json/movies.js';
import { buildMisc } from './json/misc.js';
import { buildScc } from './json/scc.js';
import { createDocumentBuilders } from './json/documents.js';
import { writeManifestIndex, writeManifestTree } from './utils/tree.js';
import { zipDirectory } from './zip/archive.js';
import { reportValidation } from './utils/validate.js';
import { assertDumpComplete, reportDumpVerification, verifyDump } from './utils/dump-guard.js';

/**
 * @typedef {object} Builder
 * @property {string} name
 * @property {string[]} aliases
 * @property {string} dir Folder (under `data/`) that receives one JSON file per entry.
 * @property {(config: import('./config.js').BuildConfig) => Promise<unknown>} run
 * @property {import('./utils/tree.js').ManifestExtension | string} [extension]
 *   Extension of the game file each entry was built from, so the JSON keeps it
 *   (`Alien.Background.json`). Omit it for indexes that mirror no single file.
 */

/** @type {Builder[]} */
const BUILDERS = [
  {
    name: 'sprites',
    aliases: [],
    dir: 'sprites',
    run: buildSprites,
    extension: (/** @type {string} */ _key, /** @type {any} */ entry) =>
      entry?.type === 'sequence' ? '.Sequence' : '.Frame',
  },
  {
    name: 'bricks',
    aliases: ['brick-styles'],
    dir: 'brick_styles',
    run: buildBrickStyles,
    extension: '.BrickStyleSheet',
  },
  {
    name: 'backgrounds',
    aliases: [],
    dir: 'backgrounds',
    run: buildBackgrounds,
    extension: '.Background',
  },
  { name: 'powerups', aliases: [], dir: 'powerups', run: buildPowerUps, extension: '.PowerUp' },
  { name: 'ships', aliases: [], dir: 'ships', run: buildShips, extension: '.PlayerShipStyleSheet' },
  {
    name: 'levels',
    aliases: ['quests'],
    dir: 'levels',
    run: buildQuestsAndLevels,
    extension: (/** @type {string} */ _key, /** @type {any} */ entry) => {
      // `_quests` and `_packs` are indexes, not level packs.
      if (typeof entry?.extension === 'string') return entry.extension;
      return _key.startsWith('_') ? '' : '.RicochetI';
    },
  },
  {
    name: 'audio',
    aliases: [],
    dir: 'audio',
    run: copyAudioAndFonts,
    // The value is the public URL, so the extension is the source one.
    extension: (/** @type {string} */ _key, /** @type {any} */ entry) =>
      typeof entry === 'string' ? extname(entry) : '',
  },
  {
    name: 'fonts',
    aliases: [],
    dir: 'fonts',
    run: buildFonts,
    // A `.font.txt` document is an object; a copied TTF is its public URL.
    extension: (/** @type {string} */ _key, /** @type {any} */ entry) =>
      typeof entry === 'string' ? '.ttf' : '.font.txt',
  },
  { name: 'movies', aliases: ['videos'], dir: 'movies', run: buildMovies, extension: '.swf' },
  { name: 'misc', aliases: ['credits'], dir: 'misc', run: buildMisc, extension: '.txt' },
  { name: 'scc', aliases: ['source-control'], dir: 'scc', run: buildScc, extension: '.scc' },
  ...createDocumentBuilders(),
];

/**
 * @param {string | undefined} only
 * @returns {Builder[]}
 * @throws {Error} When an unknown builder name is requested.
 */
function selectBuilders(only) {
  if (only === undefined) return BUILDERS;

  const requested = only
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name.length > 0);

  if (requested.length === 0) {
    throw new Error('--only requires at least one builder name.');
  }

  /** @type {Builder[]} */
  const selected = [];
  /** @type {string[]} */
  const unknown = [];

  for (const name of requested) {
    const match = BUILDERS.find(
      (builder) => builder.name === name || builder.aliases.includes(name),
    );
    if (match === undefined) {
      unknown.push(name);
    } else if (!selected.includes(match)) {
      selected.push(match);
    }
  }

  if (unknown.length > 0) {
    const valid = BUILDERS.map((builder) => builder.name).join(', ');
    throw new Error(`Unknown builder(s): ${unknown.join(', ')}\nValid names: ${valid}`);
  }

  return selected;
}

/**
 * @param {import('./cli.js').CliOptions} cli
 * @returns {Promise<void>}
 */
async function runBuild(cli) {
  const config = resolveConfig(cli);
  assertConfig(config);

  const selected = selectBuilders(cli.only);

  alogger.log(LEGAL_NOTICE);
  console.log('');
  logBanner('Carom Infinity', 'asset & level extractor');
  logField('root', config.root);
  logField('game', config.gameDir);
  logField('assets', config.assetsDir);
  logField('out', config.outDir);
  logField('data', config.dataDir);
  logField('mode', config.mode);
  logField('tasks', selected.map((b) => b.name).join(', '));
  logField('clean', String(config.clean));
  logDivider();

  if (config.shouldExtract) {
    const result = await extractGameData(config, { force: cli.force });
    if (result.cached) {
      logInfo('Reusing cached extraction (pass --force to redo it).');
    }
  } else {
    logInfo('Using pre-extracted assets, skipping data.dat.');
  }

  // Reject anything that is not a file from a known-good installation *before*
  // running the builders, so neither `dump/assets/` nor `dump/data/` ever sees
  // a foreign file. Unknown files are deleted from the extracted tree.
  const dumpReport = await verifyDump(config);
  reportDumpVerification(dumpReport);
  await assertDumpComplete(config, dumpReport);

  await mkdir(config.dataDir, { recursive: true });

  for (const [index, builder] of selected.entries()) {
    const startedAt = performance.now();

    const result = /** @type {Record<string, unknown>} */ (await builder.run(config));
    const tree = await writeManifestTree(join(config.dataDir, builder.dir), result, {
      minify: config.isProduction,
      extension: builder.extension,
    });
    await writeManifestIndex(config.dataDir, builder.dir, tree.files, {
      minify: config.isProduction,
    });

    const i = Number(index);
    if (i === 0) blogger.log(logDivider('_'));
    logStep({
      index: index + 1,
      total: selected.length,
      name: builder.name,
      detail: `data/${builder.dir}/ (${tree.count} file(s))`,
      elapsed: Number((performance.now() - startedAt).toFixed(0)),
    });
    if (i !== selected.length - 1) blogger.log(logDivider('_'));
  }

  logDivider();
  await reportValidation(config);

  if (config.isProduction) {
    await finalizeProduction(config);
  } else if (config.clean && config.shouldExtract) {
    // Only remove the scratch folder when we are the ones who created it.
    await rm(config.extractedDir, { recursive: true, force: true });
    const label = relative(config.root, config.extractedDir) || config.extractedDir;
    logInfo(`Removed ${style.gray(label)}.`);
  }

  const destination = config.isProduction ? config.archiveFile : config.outDir;
  logSummary([
    `${style.bold(style.green(`${symbols.success} Build complete`))}`,
    `${style.gray('tasks')}  ${selected.length}   ${style.gray('out')}  ${destination}`,
  ]);
}

/**
 * Packs the whole `dump/` folder into a single ZIP archive and removes the
 * scratch folders, so a production run leaves only the archive behind.
 *
 * @param {import('./config.js').BuildConfig} config
 * @returns {Promise<void>}
 */
async function finalizeProduction(config) {
  const { files, bytes } = await zipDirectory(config.dumpDir, config.archiveFile, {
    compression: 'deflate',
  });

  const label = relative(config.root, config.archiveFile) || config.archiveFile;
  const size = `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  logInfo(`Packed ${style.bold(String(files))} file(s) into ${style.gray(label)} (${size}).`);

  // Production never keeps the intermediate folders around.
  await rm(config.dumpDir, { recursive: true, force: true });
  await rm(config.extractedDir, { recursive: true, force: true });
  logInfo(`Removed ${style.gray('dump/')} and ${style.gray('extracted/')}.`);
}

async function main() {
  const cli = parseCli(process.argv.slice(2));

  if (cli.help) {
    alogger.log(USAGE);
    return;
  }

  if (cli.command === 'mods') {
    await runMods(cli);
    return;
  }

  if (cli.command === 'scc') {
    await runScc(cli);
    return;
  }

  if (cli.command === 'stats') {
    await runStats(cli);
    return;
  }

  if (cli.command === 'ricochet') {
    await runRicochet(cli);
    return;
  }

  if (cli.list) {
    logBanner('Carom Infinity', 'available builders');
    for (const builder of BUILDERS) {
      const alias =
        builder.aliases.length > 0 ? style.gray(` (alias: ${builder.aliases.join(', ')})`) : '';
      blogger.log(
        `  ${style.cyan(symbols.bullet)} ${style.bold(builder.name.padEnd(14))} ${style.gray(symbols.arrow)} data/${builder.dir}/${alias}`,
      );
    }
    return;
  }

  await runBuild(cli);
}

main().catch((error) => {
  logError(style.bold('Build failed'));
  blogger.error(`  ${style.red(error.message)}`);
  process.exitCode = 1;
});
