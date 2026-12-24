/**
 * Building the archive from inside the client.
 *
 * A player who installs the desktop window has the game and not the tools, so
 * the window offers to run the builder it was written next to: the folder of
 * the installation goes in, the archive comes out, and every line the CLI
 * prints is forwarded to the panel that called us.
 *
 * The build itself is `src/builders/index.js`, run by the window (see
 * `src-tauri/src/lib.rs`): a webview cannot read a folder of the disk, and
 * unpacking `data.dat` is not something a webview can do.
 *
 * @module web/utils/builder
 */

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { logLoad } from '#web/utils/log.js';

/**
 * Event the window writes a line of the build to.
 *
 * @type {string}
 */
export const BUILD_LINE = 'dump://line';

/** One line of the build. */
export interface BuildLine {
  /** Text of the line, without its terminator. */
  readonly line: string;
  /** Whether the builder wrote it to its error stream. */
  readonly error: boolean;
}

/** What to do with the output of a build. */
export type BuildListener = (line: BuildLine) => void;

/**
 * Builds the archive of a game folder.
 *
 * @param game Folder the game is installed in.
 * @param onLine Called once per line the builder prints, in order.
 * @returns Resolves when the archive is written.
 * @throws When the build fails, with the message of the window.
 */
export async function buildDump(game: string, onLine: BuildListener): Promise<void> {
  logLoad('build: starting', game);

  // The listener is installed before the build starts and removed after it
  // ends: a line that arrives in between would be lost, and the console would
  // show a build that skips its first step.
  const stop = await listen<BuildLine>(BUILD_LINE, (event) => {
    logLoad('build:', event.payload.line);
    onLine(event.payload);
  });

  try {
    await invoke('build_dump', { game });
    logLoad('build: finished');
  } finally {
    stop();
  }
}

/**
 * Asks the player for the folder the game is installed in.
 *
 * @returns The folder, or `undefined` when the picker was closed.
 */
export async function pickGameFolder(): Promise<string | undefined> {
  const { open } = await import('@tauri-apps/plugin-dialog');

  const folder = await open({
    directory: true,
    multiple: false,
    title: 'Where is Ricochet Infinity installed?',
  });

  // `multiple: false` gives a single path, but accept a one-element list too so
  // a platform that ignores the option cannot break the build.
  const selected = Array.isArray(folder) ? folder[0] : folder;

  return typeof selected === 'string' && selected.length > 0 ? selected : undefined;
}
