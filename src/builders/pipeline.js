/**
 * The build pipeline, without the command line around it.
 *
 * [`index.js`](index.js) parses the arguments and dispatches sub-commands, then
 * calls {@link runBuild}; the browser builder imports {@link buildProject}
 * directly with a configuration of its own. Keeping the pipeline free of
 * `process.argv` is what lets the same code run in a webview with the Node
 * built-ins polyfilled.
 *
 * @module builders/pipeline
 */

import { mkdir, rm } from 'node:fs/promises';
import { formatBytes } from 'tiny-essentials/basics/simpleMath';
import { extname, join, relative } from 'node:path';

import {
  alogger,
  blogger,
  logBanner,
  logDivider,
  logField,
  logInfo,
  logStep,
  logSummary,
  logWarn,
  style,
  symbols,
} from '#utils/logger.js';
import { LEGAL_NOTICE } from '#builders/cli.js';
import { resolveConfig, assertConfig } from '#builders/config.js';
import { assertLicensed, inspectLicense } from '#drm/index.js';
import { storeCatalogUrlFromData2 } from '#builders/utils/app-config.js';
import { extractGameData } from '#builders/utils/extract.js';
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
import { zipDirectory } from '#builders/zip/archive.js';
import { reportValidation } from '#builders/utils/validate.js';
import {
  checkTypes,
  groupDumpByType,
  supportsTypecheck,
  typeCoverage,
} from '#builders/utils/typecheck.js';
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
export const BUILDERS = [
  {
    name: 'sprites',
    aliases: [],
    dir: 'sprites',
    run: buildSprites,
    extension: (/** @type {string} */ _key, /** @type {unknown} */ entry) =>
      /** @type {{ type?: unknown } | null | undefined} */ (entry)?.type === 'sequence'
        ? '.Sequence'
        : '.Frame',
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
    extension: (/** @type {string} */ _key, /** @type {unknown} */ entry) => {
      // `_quests` and `_packs` are indexes, not level packs.
      const value = /** @type {{ extension?: unknown } | null | undefined} */ (entry);
      if (typeof value?.extension === 'string') return value.extension;
      return _key.startsWith('_') ? '' : '.RicochetI';
    },
  },
  {
    name: 'audio',
    aliases: [],
    dir: 'audio',
    run: copyAudioAndFonts,
    // The value is the public URL, so the extension is the source one.
    extension: (/** @type {string} */ _key, /** @type {unknown} */ entry) =>
      typeof entry === 'string' ? extname(entry) : '',
  },
  {
    name: 'fonts',
    aliases: [],
    dir: 'fonts',
    run: buildFonts,
    // A `.font.txt` document is an object; a copied TTF is its public URL.
    extension: (/** @type {string} */ _key, /** @type {unknown} */ entry) =>
      typeof entry === 'string' ? '.ttf' : '.font.txt',
  },
  { name: 'movies', aliases: ['videos'], dir: 'movies', run: buildMovies, extension: '.swf' },
  { name: 'misc', aliases: ['credits'], dir: 'misc', run: buildMisc, extension: '.txt' },
  {
    name: 'profile',
    aliases: ['stats', 'levelsets', 'save'],
    dir: 'profile',
    run: buildProfile,
    extension: '.dat',
  },
  { name: 'scc', aliases: ['source-control'], dir: 'scc', run: buildScc, extension: '.scc' },
  ...createDocumentBuilders(),
];

/**
 * Options that change how much of the pipeline runs.
 *
 * @typedef {object} BuildOptions
 * @property {boolean} [typecheck] Run `tsc` over the generated dump. Defaults
 *   to `true`; it is skipped automatically when the runtime has no `tsc`.
 * @property {boolean} [persistCatalogUrl] Write the `Catalog URL` from
 *   `data2.dat` to the app data folder. Defaults to `true`; the browser build
 *   turns it off because the shell persists it after saving the archive.
 * @property {'project' | 'appdata'} [catalogTarget] Where to persist the
 *   `Catalog URL`. Defaults to `'project'` (`.carominfinity/catalog.json`);
 *   only the desktop window itself passes `'appdata'`.
 * @property {boolean} [folderOnlyLicense] Restrict the DRM gate to the game
 *   folder. The browser build enables it because it cannot inspect the machine.
 */

/**
 * Resolves the `--only` flag into the builders to run.
 *
 * @param {string | undefined} only Comma-separated builder names.
 * @returns {Builder[]} The selected builders.
 * @throws {Error} When an unknown builder name is requested.
 */
export function selectBuilders(only) {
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
 * @param {BuildOptions} [options] Pipeline options.
 * @returns {Promise<void>} Resolves once the build is complete.
 */
export async function runBuild(cli, options = {}) {
  const config = resolveConfig(cli);
  assertConfig(config);

  await buildProject(config, {
    ...options,
    only: cli.only,
    force: cli.force === true,
    catalogTarget: cli.appData === true ? 'appdata' : 'project',
  });
}

/**
 * Runs the build pipeline for an already resolved configuration.
 *
 * @param {import('#builders/config.js').BuildConfig} config Resolved configuration.
 * @param {BuildOptions & { only?: string, force?: boolean }} [options] Pipeline options.
 * @returns {Promise<void>} Resolves once the build is complete.
 */
export async function buildProject(config, options = {}) {
  const selected = selectBuilders(options.only);

  // The licence gate runs before anything is read, so a copy that was never
  // paid for never reaches the dump. A copy from a shop nobody here knows is
  // not detected at all and always builds. The browser has no machine to
  // inspect, so it only looks at the selected game folder.
  const license = inspectLicense(config.gameDir, {
    folderOnly: options.folderOnlyLicense === true,
  });

  assertLicensed(license);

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
  reportLicense(license);

  const catalogUrl = storeCatalogUrlFromData2(config.gameDir, {
    root: config.root,
    target: options.catalogTarget === 'appdata' ? 'appdata' : 'project',
    persist: options.persistCatalogUrl !== false,
  });

  if (catalogUrl !== undefined) {
    logInfo(`Catalog URL: ${style.gray(catalogUrl)}`);
  }

  if (config.shouldExtract) {
    const result = await extractGameData(config, { force: options.force === true });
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

  if (options.typecheck !== false) {
    if (supportsTypecheck()) {
      reportTypes(config);
    } else {
      logWarn('Skipping the type check: TypeScript is not available in this environment.');
    }
  }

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
 * whether the build goes ahead. Which file was read, where it lives and what
 * it had to say is not something a build log has to teach.
 *
 * They are only worth printing when a shop was actually recognised: a copy
 * nobody here has an opinion about is a single line, because the steps of a
 * check that found nothing are a list of the shops the gate knows for free.
 *
 * @param {import('#drm/index.js').LicenseReport} report The licence report.
 * @returns {void}
 */
function reportLicense(report) {
  if (!report.detected) {
    logInfo('No licence check found.');

    return;
  }

  blogger.log(style.bold(style.cyan('Licence')));

  for (const { status, message } of report.steps) {
    blogger.log(`  ${LICENSE_GLYPH[status]} ${style.gray(message)}`);
  }

  blogger.log('');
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

  reportTypeCoverage(
    typeCoverage,
    result.groups.map((group) => group.type),
  );
}

/**
 * Reports whether every interface in `src/types` was exercised at least once.
 *
 * @param {(types: string[]) => { covered: string[], missing: string[] }} coverage Coverage helper.
 * @param {string[]} types Interfaces that were exercised.
 * @returns {void}
 */
function reportTypeCoverage(coverage, types) {
  const { covered, missing } = coverage(types);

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
  const formatted = formatBytes(bytes, 1);
  const size = `${formatted.value} ${formatted.unit}`;
  logInfo(`Packed ${style.bold(String(files))} file(s) into ${style.gray(label)} (${size}).`);

  // Production never keeps the intermediate folders around.
  await rm(config.dumpDir, { recursive: true, force: true });
  await rm(config.extractedDir, { recursive: true, force: true });
  logInfo(`Removed ${style.gray('dump/')} and ${style.gray('extracted/')}.`);
}
