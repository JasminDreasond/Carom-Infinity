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
  readDir as tauriReadDir,
  readFile as tauriReadFile,
  remove as tauriRemove,
  writeFile as tauriWriteFile,
} from '@tauri-apps/plugin-fs';
import {
  validateImage,
  validateMagicNumbers,
} from 'tiny-essentials/webTemplates/media/MediaValidator/v1/Browser';

import type { CatalogService } from '#api/Catalog.js';
import { fs, writeFile } from '#api/source.platform';
import { storage } from '#api/storage.platform';
import { fetchCatalogImage } from '#builders/catalog/client.js';
import { ricochetToJson } from '#builders/utils/ricochet.js';
import { thumbnailFromLevelPack } from '#builders/utils/thumbnail.js';
import { LevelPack } from '#data/LevelPack.js';
import { t } from '#web/i18n/index.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { cacheMediaBytes, loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';
import { notify } from '#web/utils/notify.js';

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
  /** Remote URL of the thumbnail, when the catalog advertised one. */
  readonly image?: string;
  /** Local file name of the cached thumbnail, when there is one. */
  readonly imageFile?: string;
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

/** A level set found in the local `rounds/` folder. */
export interface LocalLevelSet extends DownloadedLevelSet {
  /** Thumbnail embedded in the local level file, when present. */
  readonly thumbnail?: Uint8Array;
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
  /** Remote URL of the thumbnail, when the catalog advertises one. */
  readonly image?: string;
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
 * Detects the image MIME type from its magic numbers.
 *
 * `MediaValidator` delegates the signature lookup to the caller so the same
 * validator can run in the browser without pulling `file-type` into the
 * client bundle.
 *
 * @param input Image bytes.
 * @returns The detected MIME type, or `undefined` when it is not an image.
 */
async function detectImageType(
  input: Uint8Array | ArrayBuffer,
): Promise<{ mime: string } | undefined> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mime: 'image/png' };
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { mime: 'image/gif' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { mime: 'image/bmp' };
  }

  return undefined;
}

/**
 * Validates an image downloaded from the catalog API before it reaches the UI.
 *
 * @param bytes Raw image bytes.
 * @param label URL or name used in the error message.
 * @returns The validated bytes.
 * @throws {Error} When the file is not a valid image.
 */
async function validateCatalogImage(bytes: Uint8Array, label: string): Promise<Uint8Array> {
  const mime = await validateMagicNumbers({
    inputData: bytes,
    expectedType: 'image',
    fileTypeFromBuffer: detectImageType,
  });
  const result = await validateImage({
    inputData: new Blob([new Uint8Array(bytes)], { type: mime }),
  });

  if (result.error !== null) {
    throw new Error(`${label}: ${result.error}`);
  }

  return bytes;
}

/**
 * Parses and validates the bytes of a `.RicochetI` / `.RicochetLW` level set.
 *
 * @param bytes Raw file bytes.
 * @param label File name used in errors.
 * @returns The parsed level pack.
 * @throws {Error} When the bytes are not a valid level pack.
 */
export function parseLevelPack(bytes: Uint8Array, label: string): LevelPack {
  if (bytes.byteLength === 0) {
    throw new Error(`catalog-library: ${label} is empty.`);
  }

  const raw = ricochetToJson(Buffer.from(bytes), label);

  if (raw.__class__ !== 'CRoundSetUserMade') {
    throw new Error(`catalog-library: ${label} is not a level pack.`);
  }

  const pack = new LevelPack(raw as unknown as LevelPackFile);

  if (pack.length === 0) {
    throw new Error(`catalog-library: ${label} has no rounds.`);
  }

  return pack;
}

/**
 * Reads a file from the catalog folder.
 *
 * @param path Absolute path of the file.
 * @returns The raw bytes.
 */
async function readCatalogFile(path: string): Promise<Uint8Array> {
  return isTauri()
    ? new Uint8Array(await tauriReadFile(path))
    : new Uint8Array(await fs.readFile(path));
}

/**
 * Writes a file into the catalog folder.
 *
 * @param path Absolute path of the file.
 * @param data Bytes to write.
 * @returns Resolves once the file is on disk.
 */
async function writeCatalogFile(path: string, data: Uint8Array): Promise<void> {
  if (isTauri()) await tauriWriteFile(path, data);
  else await writeFile(path, data);
}

/**
 * Guesses the MIME type of an image from its URL or file name.
 *
 * @param path URL or file name.
 * @returns The MIME type.
 */
function imageMimeType(path: string): string {
  const clean = path.split(/[?#]/, 1)[0]?.toLowerCase() ?? '';

  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.bmp')) return 'image/bmp';

  return 'image/jpeg';
}

/**
 * Lists the level set files in the local rounds folder.
 *
 * @returns The file names, sorted alphabetically.
 */
async function listLocalRoundFiles(): Promise<string[]> {
  const directory = await catalogDirectory();

  if (isTauri()) {
    try {
      const entries = await tauriReadDir(directory);

      return entries
        .filter((entry) => entry.isFile && /\.ricochet(i|lw)$/i.test(entry.name))
        .map((entry) => entry.name)
        .sort((left, right) => left.localeCompare(right));
    } catch {
      return [];
    }
  }

  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });

    return entries
      .filter((entry) => !entry.isDirectory() && /\.ricochet(i|lw)$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  } catch {
    return [];
  }
}

/** Thumbnails decoded from the last local scan, keyed by file name. */
const thumbnailCache = new Map<string, Uint8Array>();

/**
 * Scans the local rounds folder and parses every level set it finds.
 *
 * A file does not have to be in `save/catalog.json` (or in the server
 * catalog) to show up here: anything in the rounds folder is a playable local
 * level set.
 *
 * Files are read one at a time and the loop yields to the event loop between
 * them, so a folder with many/large packs does not freeze the UI.
 *
 * @param {{ onProgress?: (file: string, index: number, total: number) => void }} [options] Progress callback.
 * @returns The local level sets, with their embedded thumbnails.
 */
export async function scanLocalLevelSets(
  options: {
    onProgress?: (file: string, index: number, total: number) => void;
  } = {},
): Promise<LocalLevelSet[]> {
  const metadata = listDownloadedLevelSets();
  const byFile = new Map(
    metadata.map((entry) => [safeLevelSetFile(entry.file).toLowerCase(), entry]),
  );
  const directory = await catalogDirectory();
  const files = await listLocalRoundFiles();
  const entries: LocalLevelSet[] = [];

  thumbnailCache.clear();

  for (const [index, file] of files.entries()) {
    options.onProgress?.(file, index, files.length);

    // Let the loading screen paint the current file before the synchronous
    // parse below takes the main thread.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const meta = byFile.get(file.toLowerCase());

    try {
      const bytes = await readCatalogFile(`${directory}/${file}`);
      const pack = parseLevelPack(bytes, file);
      const thumbnail = thumbnailFromLevelPack(pack.toJSON());

      if (thumbnail !== undefined) thumbnailCache.set(file.toLowerCase(), thumbnail);

      const extension = file.toLowerCase().endsWith('.ricochetlw') ? '2' : '3';

      entries.push({
        ...(meta ?? {}),
        id: meta?.id ?? file,
        name: pack.name || meta?.name || file.replace(/\.[^.]+$/, ''),
        file,
        author: pack.author || meta?.author || '',
        description: pack.description || meta?.description || '',
        rounds: pack.length || meta?.rounds || 0,
        gameVersion: meta?.gameVersion || extension,
        downloadedAt: meta?.downloadedAt ?? new Date(0).toISOString(),
        thumbnail,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      logLoad(`catalog: could not read local level set ${file}`, error);
      notify(t('catalog.invalidLevel', { error: message }));
    }
  }

  return entries;
}

/** A thumbnail ready to be painted by a screen. */
export interface CatalogThumbnail {
  /** Cache key that has to be released with {@link releaseCatalogThumbnail}. */
  readonly key: string;
  /** Shared object URL of the image. */
  readonly url: string;
}

/**
 * Releases a thumbnail returned by {@link loadLevelSetThumbnail}.
 *
 * @param thumbnail Thumbnail to release.
 * @returns Nothing.
 */
export function releaseCatalogThumbnail(thumbnail: CatalogThumbnail): void {
  releaseMedia(thumbnail.key);
}

/**
 * Loads a level set thumbnail.
 *
 * A local level file is always the source of truth: its embedded thumbnail is
 * used before touching the network. Only a set that is not on disk falls back
 * to the server image.
 *
 * @param id Identifier of the level set.
 * @param fallbackImage Remote URL to use when there is no local image.
 * @param localFile File name in the rounds folder, when the set is local.
 * @returns The thumbnail, or `undefined` when the catalog has no image.
 */
export async function loadLevelSetThumbnail(
  id: string,
  fallbackImage = '',
  localFile?: string,
): Promise<CatalogThumbnail | undefined> {
  const entry = listDownloadedLevelSets().find((candidate) => candidate.id === id);
  const file = entry?.file ?? localFile;

  if (file !== undefined && file.length > 0) {
    const key = `catalog-image:local:${file}`;
    const cached = thumbnailCache.get(file.toLowerCase());

    if (cached !== undefined) {
      return { key, url: cacheMediaBytes(key, cached, 'image/jpeg') };
    }

    try {
      const path = `${await catalogDirectory()}/${safeLevelSetFile(file)}`;
      const bytes = await readCatalogFile(path);
      const pack = parseLevelPack(bytes, file);
      const thumbnail = thumbnailFromLevelPack(pack.toJSON());

      if (thumbnail !== undefined) {
        thumbnailCache.set(file.toLowerCase(), thumbnail);

        return { key, url: cacheMediaBytes(key, thumbnail, 'image/jpeg') };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      logLoad(`catalog: could not read the thumbnail of ${file}`, error);
      notify(t('catalog.invalidLevel', { error: message }));
    }
  }

  const remote = (
    entry?.image !== undefined && entry.image.length > 0 ? entry.image : fallbackImage
  ).trim();

  if (remote.length === 0) return undefined;

  const key = `catalog-image:${remote}`;

  try {
    const url = await loadMediaBytes(key, imageMimeType(remote), async () => {
      const bytes = await fetchCatalogImage(remote);

      return validateCatalogImage(bytes, remote);
    });

    return { key, url };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    logLoad(`catalog: invalid catalog image ${remote}`, error);
    notify(t('catalog.invalidImage', { error: message }));

    return undefined;
  }
}

/**
 * Reads a downloaded level set from disk.
 *
 * @param id Identifier of the downloaded level set.
 * @param file File name to use when the set is not in `save/catalog.json`.
 * @returns The parsed pack and its metadata.
 * @throws {Error} When the level set is not downloaded or the file is missing.
 */
export async function loadDownloadedLevelSet(
  id: string,
  file?: string,
): Promise<{ entry: DownloadedLevelSet; pack: LevelPack }> {
  const entries = listDownloadedLevelSets();
  const entry = entries.find((candidate) => candidate.id === id);
  const resolvedFile = entry?.file ?? file;

  if (resolvedFile === undefined || resolvedFile.length === 0) {
    throw new Error(`catalog-library: level set ${JSON.stringify(id)} is not downloaded.`);
  }

  const path = `${await catalogDirectory()}/${safeLevelSetFile(resolvedFile)}`;

  try {
    const bytes = await readCatalogFile(path);
    const pack = parseLevelPack(bytes, resolvedFile);

    return {
      entry: entry ?? {
        id,
        name: pack.name || resolvedFile.replace(/\.[^.]+$/, ''),
        file: resolvedFile,
        author: pack.author,
        description: pack.description,
        rounds: pack.length,
        gameVersion: resolvedFile.toLowerCase().endsWith('.ricochetlw') ? '2' : '3',
        downloadedAt: new Date(0).toISOString(),
      },
      pack,
    };
  } catch (error) {
    if (entry !== undefined) {
      saveDownloadedLevelSets(entries.filter((candidate) => candidate.id !== id));
    }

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

  await writeCatalogFile(path, result.data);

  const downloaded: DownloadedLevelSet = {
    id: entry.id,
    name: entry.name,
    file,
    image: entry.image ?? '',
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
