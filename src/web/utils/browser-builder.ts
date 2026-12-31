/**
 * Builds the archive in the webview when Node.js is not installed.
 *
 * The heavy lifting lives in `src/builders/browser/`: this module is only the
 * bridge between the Tauri file system plugin (which exposes the game folder
 * and saves the result) and the pipeline.
 *
 * @module web/utils/browser-builder
 */

import { join } from '@tauri-apps/api/path';
import { mkdir, readDir, readFile, stat, writeFile } from '@tauri-apps/plugin-fs';

import { buildDumpInBrowser } from '#builders/browser/index.js';
import { parseData2CatalogUrl } from '#builders/catalog/store.js';
import { t } from '#web/i18n/index.js';
import { saveStoredCatalogUrl } from '#web/utils/catalog.js';
import { dumpDirectory } from '#web/utils/dump.js';
import { logLoad } from '#web/utils/log.js';

/** Name of the archive, which is the one the builder writes. */
const DUMP_FILE = 'r-dump.dat';

/** One file of the game folder. */
interface GameFile {
  readonly path: string;
  readonly size: number;
}

/** One line of the build. */
export interface BrowserBuildLine {
  /** Text of the line, without its terminator. */
  readonly line: string;
  /** Whether the builder wrote it to its error stream. */
  readonly error: boolean;
}

/**
 * Lists every file of the game folder.
 *
 * @param game Folder the game is installed in.
 * @returns The files, relative to `game`.
 */
async function listGameFolder(game: string): Promise<GameFile[]> {
  const files: GameFile[] = [];

  /**
   * Walks a folder recursively.
   *
   * @param folder Absolute folder to read.
   * @param prefix Path of `folder` relative to the game folder.
   * @returns Resolves once the folder was visited.
   */
  const visit = async (folder: string, prefix: string): Promise<void> => {
    const entries = await readDir(folder);

    for (const entry of entries) {
      const full = await join(folder, entry.name);
      const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;

      if (entry.isDirectory) {
        await visit(full, relative);
      } else if (entry.isFile) {
        // Only the files at the root are preloaded synchronously by the
        // licence gate, so only they need their real size up front.
        const info = prefix.length === 0 ? await stat(full) : undefined;

        files.push({ path: relative, size: info?.size ?? 0 });
      }
    }
  };

  await visit(game, '');

  return files;
}

/**
 * Builds the archive of a game folder inside the window.
 *
 * @param game Folder the game is installed in.
 * @param onLine Called once per line the builder prints, in order.
 * @returns Resolves when the archive has been saved next to the executable.
 */
export async function runBrowserBuild(
  game: string,
  onLine: (line: BrowserBuildLine) => void,
): Promise<void> {
  logLoad('build: listing the game folder', game);

  const files = await listGameFolder(game);

  logLoad(`build: ${files.length} file(s) found`);

  let catalogUrl: string | undefined;

  for (const name of ['data2.dat', 'Data2.dat']) {
    try {
      const data2 = await readFile(await join(game, name));
      catalogUrl = parseData2CatalogUrl(new TextDecoder().decode(data2));
      if (catalogUrl !== undefined) break;
    } catch {
      // `data2.dat` is optional; the build still works without it.
    }
  }

  const archive = await buildDumpInBrowser({
    files,
    read: async (path) => readFile(await join(game, ...path.split('/'))),
    log: (line, error) => {
      logLoad('build:', line);
      onLine({ line, error });
    },
  });

  if (catalogUrl !== undefined) await saveStoredCatalogUrl(catalogUrl);

  const folder = await dumpDirectory();

  if (folder === undefined) {
    throw new Error(t('error.archiveFolder'));
  }

  await mkdir(folder, { recursive: true });

  const target = await join(folder, DUMP_FILE);

  logLoad(`build: saving ${archive.byteLength} byte(s)`, target);
  await writeFile(target, archive);
  logLoad('build: archive saved');
}
