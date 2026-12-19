#!/usr/bin/env node
/**
 * Runs every round-trip check and prints a summary.
 *
 * Each check is a standalone module that exports a `run()` returning
 * `{ title, passed, failed, elapsed }`, so this runner can aggregate the
 * results without spawning child processes.
 *
 * @module test/run-all
 */
import { printBanner, printSummary } from './lib/report.mjs';
import { run as runBuild } from './build.mjs';
import { run as runCatalogClient } from './catalog-client.mjs';
import { run as runCli } from './cli.mjs';
import { run as runDumpGuard } from './dump-guard.mjs';
import { run as runDump } from './dump.mjs';
import { run as runGame } from './game.mjs';
import { run as runHash } from './hash.mjs';
import { run as runImageStream } from './image-stream.mjs';
import { run as runApi } from './api.mjs';
import { run as runCatalogSchema } from './catalog-schema.mjs';
import { run as runCatalog } from './roundtrip-catalog.mjs';
import { run as runMods } from './roundtrip-mods.mjs';
import { run as runRicochet } from './roundtrip-ricochet.mjs';
import { run as runScc } from './scc.mjs';
import { run as runSchema } from './schema.mjs';
import { run as runStats } from './roundtrip-stats.mjs';
import { run as runTypes } from './types.mjs';
import { run as runZip } from './zip.mjs';

const CHECKS = [
  runHash,
  runCli,
  runScc,
  runImageStream,
  runZip,
  runBuild,
  runCatalogClient,
  runDumpGuard,
  runRicochet,
  runStats,
  runMods,
  runCatalogSchema,
  runCatalog,
  runSchema,
  runGame,
  runDump,
  runApi,
  runTypes,
];

async function main() {
  printBanner();

  /** @type {Array<{ title: string; passed: number; failed: number; elapsed: number }>} */
  const results = [];

  for (const check of CHECKS) {
    results.push(await check());
  }

  const ok = printSummary(results);
  process.exit(ok ? 0 : 1);
}

main();
