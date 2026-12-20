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
  logWarn,
  style,
  symbols,
} from '#utils/logger.js';
import { parseCli, USAGE, LEGAL_NOTICE } from '#builders/cli.js';
import { resolveConfig, assertConfig } from '#builders/config.js';
import { assertLicensed, inspectLicense } from '#drm/index.js';
import { extractGameData } from '#builders/utils/extract.js';
import { runMods } from '#builders/mods/commands/mods.js';
import { runScc } from '#builders/scc/commands/scc.js';
import { runStats } from '#builders/stats/commands/stats.js';
import { runRicochet } from '#builders/ricochet/commands/ricochet.js';
import { runCatalog } from '#builders/catalog/commands/catalog.js';
import { buildSprites } from '#builders/json/sprites.js';
import { buildBrickStyles } from '#builders/json/brick-styles.js';
import { buildBackgrounds } from '#builders/json/backgrounds.js';
import { buildPowerUps } from '#builders/json/powerups.js';
import { buildShips } from '#builders/json/ships.js';
import { buildQuestsAndLevels } from '#builders/json/levels.js';
import { copyAudioAndFonts } from '#builders/json/audio.js';
import { buildFonts } from '#builders/json/fonts.js';
import { buildMovies } from '#builders/json/movies.js';
import { buildMisc } from '#builders/json/misc.js';
import { buildProfile } from '#builders/json/profile.js';
import { buildScc } from '#builders/json/scc.js';
import { createDocumentBuilders } from '#builders/json/documents.js';
import { writeManifestIndex, writeManifestTree } from '#builders/utils/tree.js';
import { checkTypes, groupDumpByType, typeCoverage } from '#builders/utils/typecheck.js';
import { zipDirectory } from '#builders/zip/archive.js';
import { reportValidation } from '#builders/utils/validate.js';
import {
  assertDumpComplete,
  reportDumpVerification,
  verifyDump,
} from '#builders/utils/dump-guard.js';

/**
 * One entry of the build pipeline.
 *
 * @typedef {object} Builder
 * @property {string} name Builder name.
 * @property {string[]} aliases Alternate builder names.
 * @property {string} dir Folder (under `data/`) that receives one JSON file per entry.
 * @property {(config: import('#builders/config.js').BuildConfig) => Promise<unknown>} run
 * @property {import('#builders/utils/tree.js').ManifestExtension | string} [extension]
 *   Extension of the game file each entry was built from, so the JSON keeps it
 *   (`Alien.Background.json`). Omit it for indexes that mirror no single file.
 */

/**
 * Builders that run, in order, during a build.
 *
 * @type {Builder[]}
 */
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
  {
    name: 'profile',
    aliases: ['stats', 'save'],
    dir: 'profile',
    run: buildProfile,
    extension: '.dat',
  },
  { name: 'scc', aliases: ['source-control'], dir: 'scc', run: buildScc, extension: '.scc' },
  ...createDocumentBuilders(),
];

/**
 * Resolves the `--only` flag into the builders to run.
 *
 * @param {string | undefined} only Comma-separated builder names.
 * @returns {Builder[]} The selected builders.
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

  /**
   * Builders selected so far.
   *
   * @type {Builder[]}
   */
  const selected = [];
  /**
   * Names that did not match any builder.
   *
   * @type {string[]}
   */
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
 * Runs the full build pipeline.
 *
 * @param {import('#builders/cli.js').CliOptions} cli The parsed command line.
 * @returns {Promise<void>} Resolves once the build is complete.
 */
async function runBuild(cli) {
  const config = resolveConfig(cli);
  assertConfig(config);

  const selected = selectBuilders(cli.only);

  // The licence gate runs before anything is read, so a copy that was never
  // paid for never reaches the dump. A copy from a shop nobody here knows is
  // not detected at all and always builds.
  const license = inspectLicense(config.gameDir);

  assertLicensed(license);

  alogger.log(LEGAL_NOTICE);
  console.log('');
  logBanner('Carom Infinity', 'asset & level extractor');
  logField('root', config.root);
  logField('game', config.gameDir);
  logField('license', describeLicense(license));
  logField('assets', config.assetsDir);
  logField('out', config.outDir);
  logField('data', config.dataDir);
  logField('mode', config.mode);
  logField('tasks', selected.map((b) => b.name).join(', '));
  logField('clean', String(config.clean));
  logDivider();
  reportLicense(license);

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
  reportTypes(config);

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
 * Glyph of each licence step.
 *
 * @type {Readonly<Record<import('#drm/index.js').LicenseStep['status'], string>>}
 */
const LICENSE_GLYPH = {
  pass: style.green(symbols.success),
  fail: style.red(symbols.error),
  skip: style.gray('·'),
  info: style.gray(symbols.bullet),
};

/**
 * Prints the licence check, one line per step.
 *
 * The steps are deliberately coarse: the shop, whether it is activated and
 * whether the build goes ahead. Which file was read, where it lives and what it
 * had to say is not something a build log has to teach.
 *
 * @param {import('#drm/index.js').LicenseReport} report The licence report.
 * @returns {void}
 */
function reportLicense(report) {
  blogger.log(style.bold(style.cyan('Licence')));

  for (const { status, message } of report.steps) {
    blogger.log(`  ${LICENSE_GLYPH[status]} ${style.gray(message)}`);
  }

  blogger.log('');
}

/**
 * One line for the header: where the copy came from, and what it is allowed to
 * do. The report is only interesting when a shop was recognised, so anything
 * else is summarised instead of explained.
 *
 * @param {import('#drm/index.js').LicenseReport} report The licence report.
 * @returns {string} The line to print.
 */
function describeLicense(report) {
  if (!report.detected) return 'not required';

  return `${report.name} ${style.gray('(activated)')}`;
}

/**
 * Type-checks every document the builders just wrote against `src/types/` and
 * prints how many files of each interface were validated.
 *
 * The check is the same one `mods check` runs, so a document is validated the
 * same way whether it came from the installation or from a community archive.
 *
 * @param {import('#builders/config.js').BuildConfig} config The resolved build configuration.
 * @returns {void}
 * @throws {Error} When a document does not match its interface.
 */
function reportTypes(config) {
  const groups = groupDumpByType(config.dataDir);

  if (groups.length === 0) return;

  // No `outDir`: the generated modules are scratch files, so `checkTypes()`
  // keeps them in the OS temp folder. Writing them under `dump/` would make
  // them part of the hash manifest and of the production archive.
  const result = checkTypes(groups, {
    typesDir: join(config.root, 'src/types'),
    cwd: config.root,
  });

  if (result.errors.length > 0) {
    for (const line of result.errors) {
      blogger.error(`  ${style.red(symbols.error)} ${style.red(line)}`);
    }
    throw new Error(`${result.errors.length} type error(s) in dump/data.`);
  }

  const width = Math.max(...result.groups.map((group) => group.type.length));

  blogger.log(style.bold(style.cyan('Types')));
  for (const group of result.groups) {
    blogger.log(`  ${style.gray(group.type.padEnd(width))}  ${style.white(String(group.count))}`);
  }
  blogger.log(
    `  ${style.green(symbols.success)} ${result.files} document(s) match ${style.gray('src/types')}`,
  );

  reportTypeCoverage(result.groups.map((group) => group.type));
}

/**
 * Reports whether every interface in `src/types` was exercised at least once.
 *
 * A green type check only proves that the documents the build wrote are valid;
 * it says nothing about the interfaces no builder produced. This is the only
 * place that answers "did we actually test every type?".
 *
 * A missing interface is a warning, not an error: the retail game ships a
 * different subset of the files depending on the edition (the `.scc` indexes
 * are the usual casualty), and a build that only handles what it was given is
 * still correct.
 *
 * @param {string[]} types Interfaces that were exercised.
 * @returns {void}
 */
function reportTypeCoverage(types) {
  const { covered, missing } = typeCoverage(types);

  if (missing.length === 0) {
    blogger.log(
      `  ${style.green(symbols.success)} All ${covered.length} interface(s) were exercised`,
    );
    return;
  }

  logWarn(
    `${missing.length} of ${covered.length + missing.length} interface(s) were not exercised: ` +
      style.gray(missing.join(', ')),
  );
}

/**
 * Packs the whole `dump/` folder into a single ZIP archive and removes the

/**
 * Packs the whole `dump/` folder into a single ZIP archive and removes the
 * scratch folders, so a production run leaves only the archive behind.
 *
 * @param {import('#builders/config.js').BuildConfig} config The resolved build configuration.
 * @returns {Promise<void>} Resolves once the archive is written.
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

  if (cli.command === 'catalog') {
    await runCatalog(cli);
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
