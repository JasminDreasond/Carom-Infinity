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
 * | missing | the folder to build it from | a picker, once |
 *
 * The game is opened the same way in both, so nothing above this module knows
 * which of the two it got.
 *
 * @module web/utils/dump
 */

import { invoke } from '@tauri-apps/api/core';

import { fs, removeFile, writeFile } from '#api/source.platform';
import { t } from '#web/i18n/index.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';

/** Name of the archive, which is the one the builder writes. */
export const DUMP_FILE = 'r-dump.dat';

/** Where the archive lives, in the origin private file system. */
export const DUMP_PATH = `/${DUMP_FILE}`;

/** Smallest thing that can be a ZIP: an empty one is 22 bytes. */
const ZIP_MIN_SIZE = 22;

/** What every ZIP file starts with. */
const ZIP_SIGNATURE = [0x50, 0x4b];

/**
 * The archive next to the executable, when this is the desktop window.
 *
 * @returns Its path, or `undefined` when the client is not the one that can
 *   answer.
 */
async function desktopDump(): Promise<string | undefined> {
  if (!isTauri()) return undefined;

  const path = (await invoke<string | null>('dump_file')) ?? undefined;

  logLoad(path === undefined ? 'dump: no desktop archive' : 'dump: desktop archive found', path);

  return path;
}

/**
 * Folder the desktop window reads the archive from.
 *
 * It exists even before the archive does, which is what the "Game data not
 * found" panel shows so the player knows where to put the file.
 *
 * @returns Its path, or `undefined` when the client is not the desktop window.
 */
export async function dumpDirectory(): Promise<string | undefined> {
  if (!isTauri()) return undefined;

  return (await invoke<string | null>('dump_directory')) ?? undefined;
}

/**
 * The archive of the origin private file system, when it is there.
 *
 * @returns Its path, or `undefined` when the player never picked one.
 */
async function browserDump(): Promise<string | undefined> {
  try {
    logLoad('dump: checking browser archive', DUMP_PATH);
    await fs.stat(DUMP_PATH);
    logLoad('dump: browser archive found', DUMP_PATH);

    return DUMP_PATH;
  } catch {
    logLoad('dump: no browser archive', DUMP_PATH);

    return undefined;
  }
}

/**
 * Refuses anything that cannot be the archive of the game.
 *
 * The client only ever reads one file it did not write, and a file of the
 * wrong kind has to be caught here: stored as it is, it would be read again on
 * every boot, and the only way out for the player would be to clear the
 * storage of the page.
 *
 * @param name Name of the file the player picked.
 * @param bytes Contents of the file.
 * @throws {Error} When the file is not a ZIP archive.
 */
export function assertDump(name: string, bytes: Uint8Array): void {
  if (bytes.length < ZIP_MIN_SIZE) {
    throw new Error(t('error.dumpEmpty', { name, file: DUMP_FILE }));
  }

  if (!ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new Error(t('error.dumpNotZip', { name, file: DUMP_FILE }));
  }
}

/**
 * Finds the archive the client is allowed to play.
 *
 * @returns The path the game is opened with, or `undefined` when there is no
 *   archive yet.
 */
export async function locateDump(): Promise<string | undefined> {
  logLoad(`dump: locating archive (${isTauri() ? 'desktop' : 'browser'})`);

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
  logLoad('dump: reading desktop archive');

  const bytes = new Uint8Array(await invoke<ArrayBuffer>('read_dump'));

  logLoad(`dump: read ${bytes.byteLength} byte(s)`);

  return bytes;
}

/**
 * Stores an archive that is already in memory, so the next boot finds it.
 *
 * @param name Name of the archive, used in the logs and errors.
 * @param bytes Archive contents.
 * @returns The path to open the game with.
 * @throws {Error} When the bytes are not an archive of the game.
 */
export async function installDumpBytes(name: string, bytes: Uint8Array): Promise<string> {
  assertDump(name, bytes);
  logLoad(`dump: storing ${name} at ${DUMP_PATH}`);

  await writeFile(DUMP_PATH, bytes);
  logLoad('dump: archive stored');

  return DUMP_PATH;
}

/**
 * Stores the archive the player picked, so the next boot finds it.
 *
 * @param file The file the player chose.
 * @returns The path to open the game with.
 * @throws {Error} When the file is not an archive of the game.
 */
export async function installDump(file: File): Promise<string> {
  logLoad(`dump: reading ${file.name} (${file.size} byte(s))`);

  return installDumpBytes(file.name, new Uint8Array(await file.arrayBuffer()));
}

/**
 * Forgets the archive, so the next boot asks for one again.
 *
 * @returns Resolves once the archive is gone.
 */
export async function forgetDump(): Promise<void> {
  if (isTauri()) return;

  logLoad('dump: forgetting browser archive', DUMP_PATH);

  await removeFile(DUMP_PATH).catch(() => {
    // There was nothing to forget, which is the state we wanted anyway.
  });
}
