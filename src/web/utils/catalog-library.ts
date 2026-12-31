/**
 * Local library of community level sets.
 *
 * The catalog lists sets that live on the server; a player expects a set they
 * already downloaded to keep working offline. The bytes are stored next to
 * the save (the app data folder on the desktop, the origin private file
 * system in a tab) and the metadata lives in the same storage the rest of the
 * save uses.
 *
 * @module web/utils/catalog-library
 */

import { appConfigDir, join } from '@tauri-apps/api/path';
import {
  mkdir as tauriMkdir,
  readFile as tauriReadFile,
  remove as tauriRemove,
  writeFile as tauriWriteFile,
} from '@tauri-apps/plugin-fs';

import type { CatalogService } from '#api/Catalog.js';
import { fs, writeFile } from '#api/source.platform';
import { storage } from '#api/storage.platform';
import { ricochetToJson } from '#builders/utils/ricochet.js';
import { LevelPack } from '#data/LevelPack.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';

/** Where the downloaded metadata lives in the save storage. */
const STORAGE_KEY = 'save/catalog.json';

/** Folder inside the app data / OPFS root that stores downloaded rounds. */
export const ROUNDS_DIRECTORY = 'rounds';

/** Metadata of one downloaded level set. */
export interface DownloadedLevelSet {
  /** Stable identifier (catalog id or file name). */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  /** File name, extension included. */
  readonly file: string;
  /** Author name. */
  readonly author: string;
  /** Description shown in the catalog. */
  readonly description: string;
  /** Number of rounds. */
  readonly rounds: number;
  /** `2` for Lost Worlds, `3` for Ricochet Infinity. */
  readonly gameVersion?: string;
  /** Tags the author gave the set. */
  readonly tags?: readonly string[];
  /** Average rating, `0`-`15`. */
  readonly rating?: number;
  /** Average overall rating, `0`-`15`. */
  readonly overallRating?: number;
  /** Average gameplay rating, `0`-`15`. */
  readonly gameplayRating?: number;
  /** Average visuals rating, `0`-`15`. */
  readonly visualsRating?: number;
  /** Number of times the set was rated. */
  readonly ratings?: number;
  /** Whether the server features the set. */
  readonly featured?: boolean;
  /** Download count. */
  readonly downloads?: number;
  /** Publication date, `YYYY-MM-DD`. */
  readonly date?: string;
  /** ISO timestamp of the download. */
  readonly downloadedAt: string;
}

/** The subset of a catalog entry the downloader needs. */
export interface DownloadableEntry {
  /** Stable identifier. */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  /** File name, extension included. */
  readonly file: string;
  /** Author name. */
  readonly author?: string;
  /** Description. */
  readonly description?: string;
  /** Number of rounds. */
  readonly rounds?: number;
  /** `2` for Lost Worlds, `3` for Ricochet Infinity. */
  readonly gameVersion?: string;
  /** Tags the author gave the set. */
  readonly tags?: readonly string[];
  /** Average rating, `0`-`15`. */
  readonly rating?: number;
  /** Average overall rating, `0`-`15`. */
  readonly overallRating?: number;
  /** Average gameplay rating, `0`-`15`. */
  readonly gameplayRating?: number;
  /** Average visuals rating, `0`-`15`. */
  readonly visualsRating?: number;
  /** Number of times the set was rated. */
  readonly ratings?: number;
  /** Whether the server features the set. */
  readonly featured?: boolean;
  /** Download count. */
  readonly downloads?: number;
  /** Publication date, `YYYY-MM-DD`. */
  readonly date?: string;
}

/**
 * Reads the downloaded level set list.
 *
 * @returns The metadata, newest first.
 */
export function listDownloadedLevelSets(): DownloadedLevelSet[] {
  const raw = storage.read(STORAGE_KEY);

  if (!Array.isArray(raw)) return [];

  return raw
    .filter(
      (entry): entry is DownloadedLevelSet =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as DownloadedLevelSet).id === 'string' &&
        typeof (entry as DownloadedLevelSet).file === 'string',
    )
    .map((entry) => ({ ...entry }));
}

/**
 * Persists the downloaded level set list.
 *
 * @param entries New list.
 * @returns Nothing.
 */
function saveDownloadedLevelSets(entries: readonly DownloadedLevelSet[]): void {
  storage.write(STORAGE_KEY, entries);
}

/**
 * Returns the folder that holds downloaded level sets.
 *
 * @returns `%APPDATA%/<app>/rounds` on desktop, `/rounds` in a tab.
 */
export async function catalogDirectory(): Promise<string> {
  if (isTauri()) return join(await appConfigDir(), ROUNDS_DIRECTORY);

  return `/${ROUNDS_DIRECTORY}`;
}

/**
 * Makes sure the catalog folder exists.
 *
 * @returns The folder path.
 */
async function ensureCatalogDirectory(): Promise<string> {
  const directory = await catalogDirectory();

  if (isTauri()) {
    await tauriMkdir(directory, { recursive: true }).catch(() => undefined);
  } else {
    await (fs as unknown as { mkdir?: (path: string, options?: unknown) => Promise<void> })
      .mkdir?.(directory, { recursive: true })
      .catch(() => undefined);
  }

  return directory;
}

/**
 * Makes a safe file name out of a catalog entry.
 *
 * @param file Raw file name.
 * @returns The safe leaf name.
 */
export function safeLevelSetFile(file: string): string {
  const leaf = (file.replace(/\\/g, '/').split('/').pop() ?? 'levelset').trim();
  const cleaned = leaf.replace(/[<>:"|?*\0]/g, '_');

  return cleaned.length === 0 || cleaned === '.' || cleaned === '..'
    ? 'levelset.RicochetI'
    : cleaned;
}

/**
 * Parses the bytes of a `.RicochetI` / `.RicochetLW` level set.
 *
 * @param bytes Raw file bytes.
 * @param label File name used in errors.
 * @returns The parsed level pack.
 */
export function parseLevelPack(bytes: Uint8Array, label: string): LevelPack {
  const raw = ricochetToJson(Buffer.from(bytes), label);

  return new LevelPack(raw as unknown as LevelPackFile);
}

/**
 * Reads a downloaded level set from disk.
 *
 * @param id Identifier of the downloaded level set.
 * @returns The parsed pack and its metadata.
 * @throws {Error} When the level set is not downloaded or the file is missing.
 */
export async function loadDownloadedLevelSet(
  id: string,
): Promise<{ entry: DownloadedLevelSet; pack: LevelPack }> {
  const entries = listDownloadedLevelSets();
  const entry = entries.find((candidate) => candidate.id === id);

  if (entry === undefined) {
    throw new Error(`catalog-library: level set ${JSON.stringify(id)} is not downloaded.`);
  }

  const path = `${await catalogDirectory()}/${entry.file}`;

  try {
    const bytes = isTauri()
      ? new Uint8Array(await tauriReadFile(path))
      : new Uint8Array(await fs.readFile(path));

    return { entry, pack: parseLevelPack(bytes, entry.file) };
  } catch (error) {
    saveDownloadedLevelSets(entries.filter((candidate) => candidate.id !== id));
    throw error;
  }
}

/**
 * Downloads a level set and stores it for offline play.
 *
 * @param service Open catalog service.
 * @param entry Entry to download.
 * @returns The downloaded metadata and the parsed pack.
 */
export async function downloadLevelSet(
  service: CatalogService,
  entry: DownloadableEntry,
): Promise<{ entry: DownloadedLevelSet; pack: LevelPack }> {
  const result = await service.download(entry.name);
  const file = safeLevelSetFile(entry.file.length > 0 ? entry.file : `${entry.name}.RicochetI`);
  const pack = parseLevelPack(result.data, file);
  const directory = await ensureCatalogDirectory();
  const path = `${directory}/${file}`;

  if (isTauri()) await tauriWriteFile(path, result.data);
  else await writeFile(path, result.data);

  const downloaded: DownloadedLevelSet = {
    id: entry.id,
    name: entry.name,
    file,
    author: entry.author ?? '',
    description: entry.description ?? '',
    rounds: entry.rounds ?? pack.length,
    gameVersion: entry.gameVersion ?? '',
    tags: [...(entry.tags ?? [])],
    rating: entry.rating ?? 0,
    overallRating: entry.overallRating ?? 0,
    gameplayRating: entry.gameplayRating ?? 0,
    visualsRating: entry.visualsRating ?? 0,
    ratings: entry.ratings ?? 0,
    featured: entry.featured ?? false,
    downloads: entry.downloads ?? 0,
    date: entry.date ?? '',
    downloadedAt: new Date().toISOString(),
  };
  const entries = listDownloadedLevelSets().filter((candidate) => candidate.id !== entry.id);

  entries.unshift(downloaded);
  saveDownloadedLevelSets(entries);
  logLoad(`catalog: downloaded ${entry.name} (${result.data.byteLength} byte(s))`);

  return { entry: downloaded, pack };
}

/**
 * Deletes a downloaded level set.
 *
 * @param id Identifier of the level set.
 * @returns Resolves once the file is gone.
 */
export async function removeDownloadedLevelSet(id: string): Promise<void> {
  const entries = listDownloadedLevelSets();
  const entry = entries.find((candidate) => candidate.id === id);

  if (entry === undefined) return;

  const path = `${await catalogDirectory()}/${entry.file}`;

  try {
    if (isTauri()) {
      await tauriRemove(path);
    } else {
      await (
        fs as unknown as { rm: (file: string, options?: { force?: boolean }) => Promise<void> }
      ).rm(path, { force: true });
    }
  } catch (error) {
    logLoad(`catalog: could not remove ${entry.file}`, error);
  }

  saveDownloadedLevelSets(entries.filter((candidate) => candidate.id !== id));
}
