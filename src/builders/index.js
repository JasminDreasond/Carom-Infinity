#!/usr/bin/env node
import { alogger, blogger, logBanner, logError, style, symbols } from '#utils/logger.js';
import { parseCli, USAGE } from '#builders/cli.js';
import { runMods } from '#builders/mods/commands/mods.js';
import { runScc } from '#builders/scc/commands/scc.js';
import { runStats } from '#builders/stats/commands/stats.js';
import { runLevelsets } from '#builders/levelsets/commands/levelsets.js';
import { runRicochet } from '#builders/ricochet/commands/ricochet.js';
import { runLevels } from '#builders/levels/commands/levels.js';
import { runCatalog } from '#builders/catalog/commands/catalog.js';
import { resolveRoot } from '#builders/config.js';
import { BUILDERS, runBuild } from '#builders/pipeline.js';
import { assertDevEnvironment } from '#builders/utils/dev-guard.js';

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

  if (cli.command === 'levelsets') {
    await runLevelsets(cli);
    return;
  }

  if (cli.command === 'ricochet') {
    await runRicochet(cli);
    return;
  }

  if (cli.command === 'levels') {
    await runLevels(cli);
    return;
  }

  if (cli.command === 'catalog') {
    if (cli.action === 'fetch') await assertDevEnvironment(resolveRoot(cli));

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
