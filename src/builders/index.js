#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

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
import { buildSprites } from './json/sprites.js';
import { buildBrickStyles } from './json/brick-styles.js';
import { buildBackgrounds } from './json/backgrounds.js';
import { buildPowerUps } from './json/powerups.js';
import { buildShips } from './json/ships.js';
import { buildQuestsAndLevels } from './json/levels.js';
import { copyAudioAndFonts } from './json/audio.js';
import { buildMovies } from './json/movies.js';
import { buildMisc } from './json/misc.js';
import { buildScc } from './json/scc.js';
import { createDocumentBuilders } from './json/documents.js';
import { reportValidation } from './utils/validate.js';

/**
 * @typedef {object} Builder
 * @property {string} name
 * @property {string[]} aliases
 * @property {string} file Output JSON file name.
 * @property {(config: import('./config.js').BuildConfig) => Promise<unknown>} run
 */

/** @type {Builder[]} */
const BUILDERS = [
  { name: 'sprites', aliases: [], file: 'sprites.json', run: buildSprites },
  { name: 'bricks', aliases: ['brick-styles'], file: 'brick_styles.json', run: buildBrickStyles },
  { name: 'backgrounds', aliases: [], file: 'backgrounds.json', run: buildBackgrounds },
  { name: 'powerups', aliases: [], file: 'powerups.json', run: buildPowerUps },
  { name: 'ships', aliases: [], file: 'ships.json', run: buildShips },
  { name: 'levels', aliases: ['quests'], file: 'quests.json', run: buildQuestsAndLevels },
  { name: 'audio', aliases: [], file: 'audio.json', run: copyAudioAndFonts },
  { name: 'movies', aliases: ['videos'], file: 'movies.json', run: buildMovies },
  { name: 'misc', aliases: ['credits'], file: 'misc.json', run: buildMisc },
  { name: 'scc', aliases: ['source-control'], file: 'scc.json', run: buildScc },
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

  await fs.mkdir(config.dataDir, { recursive: true });

  for (const [index, builder] of selected.entries()) {
    const startedAt = performance.now();

    const result = await builder.run(config);
    await fs.writeFile(
      path.join(config.dataDir, builder.file),
      JSON.stringify(result, null, 2),
      'utf8',
    );

    logStep({
      index: index + 1,
      total: selected.length,
      name: builder.name,
      detail: `data/${builder.file}`,
      elapsed: Number((performance.now() - startedAt).toFixed(0)),
    });
  }

  logDivider();
  await reportValidation(config);

  // Only remove the scratch folder when we are the ones who created it.
  if (config.clean && config.shouldExtract) {
    await fs.rm(config.extractedDir, { recursive: true, force: true });
    const label = path.relative(config.root, config.extractedDir) || config.extractedDir;
    logInfo(`Removed ${style.gray(label)}.`);
  }

  logSummary([
    `${style.bold(style.green(`${symbols.success} Build complete`))}`,
    `${style.gray('tasks')}  ${selected.length}   ${style.gray('out')}  ${config.outDir}`,
  ]);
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

  if (cli.list) {
    logBanner('Carom Infinity', 'available builders');
    for (const builder of BUILDERS) {
      const alias =
        builder.aliases.length > 0 ? style.gray(` (alias: ${builder.aliases.join(', ')})`) : '';
      blogger.log(
        `  ${style.cyan(symbols.bullet)} ${style.bold(builder.name.padEnd(14))} ${style.gray(symbols.arrow)} data/${builder.file}${alias}`,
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
