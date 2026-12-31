/**
 * Builds `r-dump.dat` from a folder picked in a regular browser tab.
 *
 * Unlike the desktop shell, a tab has no file system plugin: the player picks
 * the game folder with `<input type="file" webkitdirectory>`, the browser
 * hands us a flat `FileList`, and this module turns it back into the relative
 * paths the pipeline expects before delegating to the shared browser builder.
 *
 * @module web/utils/web-builder
 */

import { buildDumpInBrowser } from '#builders/browser/index.js';
import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';

/** One line printed by the build. */
export interface WebBuildLine {
  /** Text of the line, without its terminator. */
  readonly line: string;
  /** Whether the line came from the error stream. */
  readonly error: boolean;
}

/**
 * Returns the path of a picked file relative to the selected game folder.
 *
 * `webkitRelativePath` includes the selected folder itself as its first
 * segment (`Ricochet Infinity/data2.dat`); the pipeline expects the folder to
 * be the root (`data2.dat`).
 *
 * @param file File picked by the player.
 * @returns Path relative to the selected folder, POSIX style.
 */
export function relativeGamePath(file: File): string {
  const raw = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
  const slash = raw.indexOf('/');

  return slash === -1 ? raw : raw.slice(slash + 1);
}

/**
 * Builds the archive from the files of a directory picker.
 *
 * @param input Files selected by the player.
 * @param onLine Called once per line the builder prints, in order.
 * @returns The archive bytes.
 */
export async function buildDumpFromFiles(
  input: FileList | File[],
  onLine: (line: WebBuildLine) => void = () => {},
): Promise<Uint8Array> {
  const entries = Array.from(input)
    .map((file) => ({ file, path: relativeGamePath(file) }))
    .filter(({ path }) => path.length > 0);

  if (entries.length === 0) {
    throw new Error(t('error.folderEmpty'));
  }

  const byPath = new Map(entries.map((entry) => [entry.path, entry.file]));

  logLoad(`build: ${entries.length} file(s) selected`);

  return buildDumpInBrowser({
    files: entries.map(({ file, path }) => ({ path, size: file.size })),
    read: async (path) => {
      const file = byPath.get(path);

      if (file === undefined) throw new Error(t('error.unknownGameFile', { path }));

      return new Uint8Array(await file.arrayBuffer());
    },
    log: (line, error) => {
      logLoad('build:', line);
      onLine({ line, error });
    },
  });
}
