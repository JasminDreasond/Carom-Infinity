/**
 * The Node CLI, in the window.
 *
 * Every sub-command of `src/builders/index.js` is available here with the same
 * arguments: the parser is the same (`parseCli`), the dispatch is the same and
 * the files live in the virtual file system mounted on OPFS. The Tauri shell
 * exposes it as a console so the desktop executable is enough to run the whole
 * tool.
 *
 * @module builders/browser/cli
 */

import { USAGE } from '#builders/cli.js';
import { parseCli } from '#builders/cli.js';
import { BUILDERS, runBuild } from '#builders/pipeline.js';
import { runMods } from '#builders/mods/commands/mods.js';
import { runScc } from '#builders/scc/commands/scc.js';
import { runStats } from '#builders/stats/commands/stats.js';
import { runLevelsets } from '#builders/levelsets/commands/levelsets.js';
import { runRicochet } from '#builders/ricochet/commands/ricochet.js';
import { runLevels } from '#builders/levels/commands/levels.js';
import { runCatalog } from '#builders/catalog/commands/catalog.js';
import { setRegistrySnapshot } from '#builders/browser/child-process.js';
import { WORKSPACE } from '#builders/browser/vfs.js';

export { WORKSPACE };

/**
 * Formats the `--help` output, optionally appending the host help section.
 *
 * @param {string} [footer] Extra help section for a host shell.
 * @returns {string} The help text.
 */
export function formatHelp(footer) {
  return footer === undefined ? USAGE : `${USAGE}\n\n${footer}`;
}

/**
 * Captures everything the CLI prints and forwards it to `onLine`.
 *
 * @param {(line: string, error: boolean) => void} onLine Sink.
 * @returns {() => void} Restores the original streams.
 */
function captureOutput(onLine) {
  const methods = /** @type {const} */ (['log', 'info', 'warn', 'error', 'debug']);
  /** @type {Record<string, (...args: unknown[]) => void>} */
  const original = {};

  /**
   * @param {unknown[]} args Console arguments.
   * @param {boolean} error Whether the message came from an error stream.
   * @returns {void}
   */
  const forward = (args, error) => {
    const text = args
      .map((arg) => (typeof arg === 'string' ? arg : String(arg)))
      .join(' ')
      .replace(/\u001b\[[0-9;]*m/g, '');

    // Keep the chunk intact: splitting a large JSON payload into one call per
    // line blocks the UI and creates thousands of DOM nodes.
    onLine(text, error);
  };

  for (const method of methods) {
    original[method] = console[method].bind(console);
    console[method] = (...args) => {
      original[method](...args);
      forward(args, method === 'error' || method === 'warn');
    };
  }

  const runtime =
    /** @type {{ stdout?: { write: (chunk: unknown) => void }, stderr?: { write: (chunk: unknown) => void } }} */ (
      /** @type {unknown} */ (process)
    );
  const previousStdout = runtime.stdout;
  const previousStderr = runtime.stderr;

  // `process` is the browser polyfill: it has no stdout/stderr until someone
  // creates them.
  runtime.stdout = { write: (/** @type {unknown} */ chunk) => onLine(String(chunk), false) };
  runtime.stderr = { write: (/** @type {unknown} */ chunk) => onLine(String(chunk), true) };

  return () => {
    for (const method of methods) console[method] = original[method];

    if (previousStdout === undefined) delete runtime.stdout;
    else runtime.stdout = previousStdout;

    if (previousStderr === undefined) delete runtime.stderr;
    else runtime.stderr = previousStderr;
  };
}

/**
 * Runs a CLI command with the same arguments the binary accepts.
 *
 * @param {string[]} argv Arguments, without `node` and the script name.
 * @param {object} [options] Runtime options.
 * @param {(line: string, error: boolean) => void} [options.onLine] Receives every line.
 * @param {string} [options.cwd] Working directory for relative paths.
 * @param {string} [options.platform] Host platform, for the licence gate.
 * @param {string} [options.home] Host home directory, for the licence gate.
 * @param {Record<string, string>} [options.registry] Registry snapshot for Windows.
 * @param {string} [options.helpFooter] Extra text appended to `--help` by a host shell.
 * @returns {Promise<{ code: number, output: string }>} Exit code and full output.
 */
export async function runCli(argv, options = {}) {
  /** @type {string[]} */
  const lines = [];
  const onLine = options.onLine ?? (() => {});
  const push = (/** @type {string} */ line, /** @type {boolean} */ error) => {
    lines.push(line);
    onLine(line, error);
  };

  const restore = captureOutput(push);
  const runtime = /** @type {{ platform?: string }} */ (/** @type {unknown} */ (process));
  const previousCwd = process.cwd;
  const previousPlatform = process.platform;
  const previousHome = process.env.HOME;
  const previousUserProfile = process.env.USERPROFILE;

  try {
    process.cwd = () => options.cwd ?? WORKSPACE;
    if (options.platform !== undefined) runtime.platform = options.platform;
    if (options.home !== undefined) {
      process.env.HOME = options.home;
      process.env.USERPROFILE = options.home;
    }

    setRegistrySnapshot(options.registry);

    const cli = parseCli(argv);

    if (cli.help) {
      push(formatHelp(options.helpFooter), false);
      return { code: 0, output: lines.join('\n') };
    }

    if (cli.list) {
      for (const builder of BUILDERS) {
        const alias = builder.aliases.length > 0 ? ` (alias: ${builder.aliases.join(', ')})` : '';
        push(`  ${builder.name.padEnd(14)} → data/${builder.dir}/${alias}`, false);
      }

      return { code: 0, output: lines.join('\n') };
    }

    switch (cli.command) {
      case 'build':
        // There is no ffmpeg in the window: the movies step would fail on the
        // missing binary, so it is always skipped here.
        cli.skipMovies = true;
        await runBuild(cli);
        break;
      case 'mods':
        await runMods(cli);
        break;
      case 'scc':
        await runScc(cli);
        break;
      case 'stats':
        await runStats(cli);
        break;
      case 'levelsets':
        await runLevelsets(cli);
        break;
      case 'ricochet':
        await runRicochet(cli);
        break;
      case 'levels':
        await runLevels(cli);
        break;
      case 'catalog':
        await runCatalog(cli);
        break;
      default:
        throw new Error(`Unknown command: ${String(cli.command)}`);
    }

    return { code: 0, output: lines.join('\n') };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    push(message, true);

    return { code: 1, output: lines.join('\n') };
  } finally {
    process.cwd = previousCwd;
    runtime.platform = previousPlatform;

    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;

    if (previousUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = previousUserProfile;

    setRegistrySnapshot(undefined);
    restore();
  }
}
