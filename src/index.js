import fs from 'node:fs/promises';
import path from 'node:path';

import { parseCli, USAGE, LEGAL_NOTICE } from './cli.js';
import { resolveConfig, assertConfig } from './config.js';
import { extractGameData } from './extract.js';
import { buildSprites } from './builders/sprites.js';
import { buildBrickStyles } from './builders/brick-styles.js';
import { buildBackgrounds } from './builders/backgrounds.js';
import { buildPowerUps } from './builders/powerups.js';
import { buildShips } from './builders/ships.js';
import { buildQuestsAndLevels } from './builders/levels.js';
import { copyAudioAndFonts } from './builders/audio.js';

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
    const match = BUILDERS.find((builder) => builder.name === name || builder.aliases.includes(name));
    if (match === undefined) {
      unknown.push(name);
    } else if (!selected.includes(match)) {
      selected.push(match);
    }
  }

  if (unknown.length > 0) {
    const valid = BUILDERS.map((builder) => builder.name).join(', ');
    throw new Error(`Unknown builder(s): ${unknown.join(', ')}.\nValid names: ${valid}`);
  }

  return selected;
}

async function main() {
  const cli = parseCli(process.argv.slice(2));

  if (cli.help) {
    console.log(USAGE);
    return;
  }

  if (cli.list) {
    for (const builder of BUILDERS) {
      const alias = builder.aliases.length > 0 ? ` (alias: ${builder.aliases.join(', ')})` : '';
      console.log(`${builder.name.padEnd(14)} -> data/${builder.file}${alias}`);
    }
    return;
  }

  const config = resolveConfig(cli);
  assertConfig(config);

  const selected = selectBuilders(cli.only);

  console.log(`[build_assets] ${LEGAL_NOTICE.replace(/\n/g, '\n[build_assets] ')}`);
  console.log('');
  console.log(`[build_assets] root   = ${config.root}`);
  console.log(`[build_assets] game   = ${config.gameDir}`);
  console.log(`[build_assets] assets = ${config.assetsDir}`);
  console.log(`[build_assets] out    = ${config.outDir}`);
  console.log(`[build_assets] tasks  = ${selected.map((b) => b.name).join(', ')}`);

  if (config.shouldExtract) {
    const result = await extractGameData(config, { force: cli.force });
    if (result.cached) {
      console.log('[build_assets] Reusing cached extraction (pass --force to redo it).');
    }
  } else {
    console.log('[build_assets] Using pre-extracted assets, skipping data.dat.');
  }

  await fs.mkdir(path.join(config.outDir, 'data'), { recursive: true });

  for (const [index, builder] of selected.entries()) {
    const label = `[${index + 1}/${selected.length}] ${builder.name}`;
    const startedAt = performance.now();

    const result = await builder.run(config);
    await fs.writeFile(
      path.join(config.outDir, 'data', builder.file),
      JSON.stringify(result),
      'utf8',
    );

    const elapsed = (performance.now() - startedAt).toFixed(0);
    console.log(`${label} -> data/${builder.file} (${elapsed} ms)`);
  }

  console.log('[build_assets] COMPLETE!');
}

main().catch((error) => {
  console.error('[build_assets] FAILED:', error.message);
  process.exitCode = 1;
});
