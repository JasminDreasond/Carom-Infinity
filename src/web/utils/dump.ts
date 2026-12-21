/**
 * The archive the client plays, and how it is found.
 *
 * The client ships no game: it plays the `r-dump.dat` the builder produces,
 * and the two places it can be are as different as the platforms are.
 *
 * | | desktop | tab |
 * | :-- | :-- | :-- |
 * | where | next to the executable | the origin private file system |
 * | found by | a command of the window (`dump_file`) | `stat` on the OPFS |
 * | missing | the folder to drop the file in | a picker, once |
 *
 * The game is opened the same way in both, so nothing above this module knows
 * which of the two it got.
 *
 * @module web/utils/dump
 */

import { invoke } from '@tauri-apps/api/core';

import { fs, writeFile } from '#api/source.platform';
import { isTauri } from '#web/utils/environment.js';

/** Name of the archive, which is the one the builder writes. */
export const DUMP_FILE = 'r-dump.dat';

/** Where the archive lives, in the origin private file system. */
export const DUMP_PATH = `/${DUMP_FILE}`;

/**
 * The archive next to the executable, when this is the desktop window.
 *
 * @returns Its path, or `undefined` when the client is not the one that can
 *   answer.
 */
async function desktopDump(): Promise<string | undefined> {
  if (!isTauri()) return undefined;

  return (await invoke<string | null>('dump_file')) ?? undefined;
}

/**
 * The archive of the origin private file system, when it is there.
 *
 * @returns Its path, or `undefined` when the player never picked one.
 */
async function browserDump(): Promise<string | undefined> {
  try {
    await fs.stat(DUMP_PATH);

    return DUMP_PATH;
  } catch {
    return undefined;
  }
}

/**
 * Finds the archive the client is allowed to play.
 *
 * @returns The path the game is opened with, or `undefined` when there is no
 *   archive yet.
 */
export async function locateDump(): Promise<string | undefined> {
  return isTauri() ? desktopDump() : browserDump();
}

/**
 * Reads the archive the desktop window found next to the executable.
 *
 * The bytes come from Rust: the window is not allowed to read the disk, and
 * the archive is far too big to be worth a copy through JSON.
 *
 * @returns The archive.
 */
export async function readDesktopDump(): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('read_dump'));
}

/**
 * Stores the archive the player picked, so the next boot finds it.
 *
 * @param file The file the player chose.
 * @returns The path to open the game with.
 */
export async function installDump(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  // An empty file is the one mistake worth catching here: it is what an
  // interrupted copy leaves behind, and the ZIP reader would blame the format.
  if (bytes.length === 0) throw new Error(`${file.name} is empty.`);

  await writeFile(DUMP_PATH, bytes);

  return DUMP_PATH;
}
