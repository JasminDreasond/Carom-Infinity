import fs from 'node:fs/promises';
import path from 'node:path';

import { alogger, blogger } from './logger.js';
import { parseCli, USAGE, LEGAL_NOTICE } from './cli.js';
import { resolveConfig, assertConfig } from './builders/config.js';
import { extractGameData } from './builders/utils/extract.js';
import { runMods } from './builders/mods/commands/mods.js';
import { buildSprites } from './builders/json/sprites.js';
import { buildBrickStyles } from './builders/json/brick-styles.js';
import { buildBackgrounds } from './builders/json/backgrounds.js';
import { buildPowerUps } from './builders/json/powerups.js';
import { buildShips } from './builders/json/ships.js';
import { buildQuestsAndLevels } from './builders/json/levels.js';
import { copyAudioAndFonts } from './builders/json/audio.js';
import { buildMovies } from './builders/json/movies.js';
import { buildMisc } from './builders/json/misc.js';
import { createDocumentBuilders } from './builders/json/documents.js';
import { reportValidation } from './builders/utils/validate.js';

/**
 * @typedef {object} Builder
 * @property {string} name
 * @property {string[]} aliases
 * @property {string} file Output JSON file name.
 * @property {(config: import('./builders/config.js').BuildConfig) => Promise<unknown>} run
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

  alogger.log(`${LEGAL_NOTICE.replace(/\n/g, '\n')}`);
  console.log('');
  blogger.log(`root   = ${config.root}`);
  blogger.log(`game   = ${config.gameDir}`);
  blogger.log(`assets = ${config.assetsDir}`);
  blogger.log(`out    = ${config.outDir}`);
  blogger.log(`data   = ${config.dataDir}`);
  blogger.log(`tasks  = ${selected.map((b) => b.name).join(', ')}`);
  blogger.log(`clean  = ${config.clean}`);

  if (config.shouldExtract) {
    const result = await extractGameData(config, { force: cli.force });
    if (result.cached) {
      blogger.log('Reusing cached extraction (pass --force to redo it).');
    }
  } else {
    blogger.log('Using pre-extracted assets, skipping data.dat.');
  }

  await fs.mkdir(config.dataDir, { recursive: true });

  for (const [index, builder] of selected.entries()) {
    const label = `[${index + 1}/${selected.length}] ${builder.name}`;
    const startedAt = performance.now();

    const result = await builder.run(config);
    await fs.writeFile(
      path.join(config.dataDir, builder.file),
      JSON.stringify(result, null, 2),
      'utf8',
    );

    const elapsed = (performance.now() - startedAt).toFixed(0);
    blogger.log(`${label} -> data/${builder.file} (${elapsed} ms)`);
  }

  await reportValidation(config);

  // Only remove the scratch folder when we are the ones who created it.
  if (config.clean && config.shouldExtract) {
    await fs.rm(config.extractedDir, { recursive: true, force: true });
    const label = path.relative(config.root, config.extractedDir) || config.extractedDir;
    blogger.log(`Removed ${label}.`);
  }

  blogger.log('COMPLETE!');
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

  if (cli.list) {
    for (const builder of BUILDERS) {
      const alias = builder.aliases.length > 0 ? ` (alias: ${builder.aliases.join(', ')})` : '';
      blogger.log(`${builder.name.padEnd(14)} -> data/${builder.file}${alias}`);
    }
    return;
  }

  await runBuild(cli);
}

main().catch((error) => {
  blogger.error('FAILED:', error.message);
  process.exitCode = 1;
});
