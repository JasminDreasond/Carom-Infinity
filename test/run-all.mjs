#!/usr/bin/env node
/**
 * Runs every round-trip check and prints a summary.
 *
 * Each check is a standalone module that exports a `run()` returning
 * `{ title, passed, failed, elapsed }`, so this runner can aggregate the
 * results without spawning child processes.
 *
 * Flags:
 *
 * - `--no-pass` / `--failures-only` — hide the successful entries.
 * - `--quiet` — hide every per-file line.
 * - `--require-dump` — fail (instead of skip) when `dump/` is missing.
 *
 * @module test/run-all
 */
import { printBanner, printSummary } from './lib/report.mjs';
import { withCleanTemp } from './lib/temp.mjs';
import { run as runApi } from './api.mjs';
import { run as runAudio } from './audio.mjs';
import { run as runBuild } from './build.mjs';
import { run as runBrowserBuild } from './browser-build.mjs';
import { run as runBrowserCli } from './browser-cli.mjs';
import { run as runBrowserCodecs } from './browser-codecs.mjs';
import { run as runBrowserBuilder } from './browser-builder.mjs';
import { run as runBuildFresh } from './build-fresh.mjs';
import { run as runCatalogCommand } from './catalog-command.mjs';
import { run as runCatalogDates } from './catalog-dates.mjs';
import { run as runCatalogClient } from './catalog-client.mjs';
import { run as runCatalogSchema } from './catalog-schema.mjs';
import { run as runCli } from './cli.mjs';
import { run as runDevGuard } from './dev-guard.mjs';
import { run as runDocs } from './docs.mjs';
import { run as runDrm } from './drm.mjs';
import { run as runDump } from './dump.mjs';
import { run as runDumpGuard } from './dump-guard.mjs';
import { run as runExportHashes } from './export-hashes.mjs';
import { run as runGame } from './game.mjs';
import { run as runHash } from './hash.mjs';
import { run as runImageStream } from './image-stream.mjs';
import { run as runLevelsCommand } from './levels-command.mjs';
import { run as runLogger } from './logger.mjs';
import { run as runModsCommand } from './mods-command.mjs';
import { run as runModsOverlay } from './mods-overlay.mjs';
import { run as runParseArgs } from './parse-args.mjs';
import { run as runRobustness } from './robustness.mjs';
import { run as runCatalog } from './roundtrip-catalog.mjs';
import { run as runMods } from './roundtrip-mods.mjs';
import { run as runRicochet } from './roundtrip-ricochet.mjs';
import { run as runStats } from './roundtrip-stats.mjs';
import { run as runScc } from './scc.mjs';
import { run as runSchema } from './schema.mjs';
import { run as runSchemas } from './schemas.mjs';
import { run as runTypes } from './types.mjs';
import { run as runWeb } from './web.mjs';
import { run as runZip } from './zip.mjs';

const CHECKS = [
  // Pure unit checks (no game, no dump).
  runHash,
  runCli,
  runScc,
  runImageStream,
  runZip,
  runAudio,
  runBuild,
  runBrowserBuilder,
  runParseArgs,
  runCatalogClient,
  runCatalogCommand,
  runCatalogDates,
  runLevelsCommand,
  runModsCommand,
  runModsOverlay,
  runCatalogSchema,
  runDevGuard,
  runSchema,
  runSchemas,
  runLogger,
  runExportHashes,
  runDocs,
  runDrm,
  runDumpGuard,
  runRobustness,
  runWeb,
  // Round-trips (need the game install).
  runRicochet,
  runStats,
  runMods,
  runCatalog,
  runGame,
  // Layers (need the built dump).
  runDump,
  runApi,
  runTypes,
  // The build itself (needs the game install).
  runBuildFresh,
  // The browser build must produce the same hashes as the Node one.
  runBrowserBuild,
  // The CLI itself, running inside the window.
  runBrowserCli,
  // The binary codecs must match between Node.js and the browser.
  runBrowserCodecs,
];

async function main() {
  printBanner();

  /** @type {Array<{ title: string; passed: number; failed: number; elapsed: number }>} */
  const results = [];

  // `temp/` is scratch space: start from a clean slate and leave it empty,
  // whatever happens (a failing check, Ctrl+C, an uncaught error).
  const ok = await withCleanTemp(async () => {
    for (const check of CHECKS) {
      results.push(await check());
    }

    return printSummary(results);
  });

  process.exit(ok ? 0 : 1);
}

main();
