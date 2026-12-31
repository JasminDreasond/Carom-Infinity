/**
 * Where `.red` mods live and how the Options screen manages them.
 *
 * On the desktop window they are plain files inside `%APPDATA%/<app>/mods`;
 * in a browser tab they live in the origin private file system under `/mods`.
 * The original `.red` file is never modified: the game reads it into memory
 * when it boots.
 *
 * @module web/utils/mods
 */

import { appConfigDir, join } from '@tauri-apps/api/path';
import { openPath } from '@tauri-apps/plugin-opener';
import {
  mkdir as tauriMkdir,
  readDir,
  readFile as tauriReadFile,
  remove as tauriRemove,
  writeFile as tauriWriteFile,
} from '@tauri-apps/plugin-fs';

import { ModOverlay, parseModArchive } from '#api/Mods.js';
import { fs, removeFile, writeFile } from '#api/source.platform';
import { t } from '#web/i18n/index.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { isSafeMode } from '#web/utils/safe-mode.js';
import { settings } from '#web/utils/settings.js';

/** One `.red` file found in the mods folder. */
export interface ModInfo {
  /** File name without the `.red` extension. */
  readonly name: string;
  /** File name on disk. */
  readonly file: string;
  /** Full path (desktop) or OPFS path (browser). */
  readonly path: string;
  /** Size in bytes. */
  readonly size: number;
  /** Whether the mod is enabled. */
  readonly enabled: boolean;
}

/**
 * Returns the folder that holds the mods.
 *
 * @returns `%APPDATA%/<app>/mods` on desktop, `/mods` in a tab.
 */
export async function modsDirectory(): Promise<string> {
  if (isTauri()) return join(await appConfigDir(), 'mods');

  return '/mods';
}

/**
 * Ensures the mods folder exists.
 *
 * @returns The folder path.
 */
async function ensureModsDirectory(): Promise<string> {
  const directory = await modsDirectory();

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
 * Opens the mods folder in the file manager of the desktop window.
 *
 * @returns Resolves once the folder was handed to the system.
 * @throws {Error} When the client is not running in the desktop window.
 */
export async function openModsDirectory(): Promise<void> {
  if (!isTauri()) throw new Error(t('error.modsFolderDesktop'));

  const directory = await ensureModsDirectory();

  await openPath(directory);
}

/**
 * Validates a mod file name and strips any directory component.
 *
 * @param name Raw name.
 * @returns Safe `.red` file name.
 */
export function modFileName(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? '';

  if (base.length === 0 || !base.toLowerCase().endsWith('.red')) {
    throw new Error(t('error.invalidModFile', { name }));
  }

  if (base === '.' || base === '..' || base.includes('\0')) {
    throw new Error(t('error.invalidModName', { name }));
  }

  return base;
}

/**
 * Reads the disabled mod names from the settings document.
 *
 * @returns Disabled file names.
 */
function disabledMods(): string[] {
  try {
    const parsed: unknown = JSON.parse(String(settings.get('disabledMods') || '[]'));

    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Saves the disabled mod list.
 *
 * @param names Disabled file names.
 * @returns Nothing.
 */
function saveDisabledMods(names: readonly string[]): void {
  settings.set('disabledMods', JSON.stringify([...new Set(names)].sort()));
}

/**
 * Reads the configured load order of the mods.
 *
 * @returns File names in load order.
 */
export function readModOrder(): string[] {
  try {
    const parsed: unknown = JSON.parse(String(settings.get('modOrder') || '[]'));

    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Persists the load order of the mods.
 *
 * @param order File names in load order.
 * @returns Nothing.
 */
export function saveModOrder(order: readonly string[]): void {
  settings.set('modOrder', JSON.stringify([...new Set(order)]));
}

/**
 * Moves a mod one position in the load order.
 *
 * The list is loaded from top to bottom, so the last mod wins when two mods
 * change the same file.
 *
 * @param file File name to move.
 * @param direction `-1` to move up, `1` to move down.
 * @returns Resolves once the new order is saved.
 */
export async function moveMod(file: string, direction: -1 | 1): Promise<void> {
  const mods = await listMods();
  const order = mods.map((mod) => mod.file);
  const index = order.indexOf(file);
  const target = index + direction;

  if (index === -1 || target < 0 || target >= order.length) return;

  const current = order[index];

  order[index] = order[target];
  order[target] = current;
  saveModOrder(order);
  logLoad(`mods: moved ${file} to position ${target + 1}`);
}

/**
 * Lists the installed mods.
 *
 * @returns The mods in load order.
 */
export async function listMods(): Promise<ModInfo[]> {
  const order = readModOrder();
  const position = new Map(order.map((file, index) => [file, index]));
  const sortMods = (mods: ModInfo[]): ModInfo[] =>
    mods.sort((a, b) => {
      const left = position.get(a.file);
      const right = position.get(b.file);

      if (left !== undefined && right !== undefined) return left - right;
      if (left !== undefined) return -1;
      if (right !== undefined) return 1;

      return a.file.localeCompare(b.file);
    });

  return sortMods(await readMods());
}

/**
 * Reads the installed mods without applying the saved order.
 *
 * @returns The mods, sorted by file name.
 */
async function readMods(): Promise<ModInfo[]> {
  const directory = await modsDirectory();
  const disabled = new Set(disabledMods());

  if (isTauri()) {
    let entries: Awaited<ReturnType<typeof readDir>> = [];

    try {
      entries = await readDir(directory);
    } catch {
      return [];
    }

    const mods: ModInfo[] = [];

    for (const entry of entries) {
      if (!entry.isFile || !entry.name.toLowerCase().endsWith('.red')) continue;
      const path = await join(directory, entry.name);
      let size = 0;

      try {
        const bytes = await tauriReadFile(path);

        size = bytes.byteLength;
      } catch {
        // A file that disappeared between readDir and readFile is simply
        // skipped by the next listing.
      }

      mods.push({
        name: entry.name.replace(/\.red$/i, ''),
        file: entry.name,
        path,
        size,
        enabled: !disabled.has(entry.name),
      });
    }

    return mods.sort((a, b) => a.file.localeCompare(b.file));
  }

  let entries: Array<{ name: string; isDirectory: () => boolean }> = [];

  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const mods: ModInfo[] = [];

  for (const entry of entries) {
    if (entry.isDirectory() || !entry.name.toLowerCase().endsWith('.red')) continue;
    const path = `${directory}/${entry.name}`;
    let size = 0;

    try {
      size = (await fs.stat(path)).size;
    } catch {
      // Keep the entry with an unknown size; the next listing drops it when
      // the file is really gone.
    }

    mods.push({
      name: entry.name.replace(/\.red$/i, ''),
      file: entry.name,
      path,
      size,
      enabled: !disabled.has(entry.name),
    });
  }

  return mods.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Reads a mod file.
 *
 * @param file File name.
 * @returns The bytes.
 */
async function readModFile(file: string): Promise<Uint8Array> {
  const directory = await modsDirectory();
  const path = `${directory}/${file}`;

  if (isTauri()) return new Uint8Array(await tauriReadFile(path));

  return new Uint8Array(await fs.readFile(path));
}

/**
 * Writes a `.red` file, creating the mods folder when needed.
 *
 * @param file File name.
 * @param bytes File contents.
 * @returns The full path.
 */
async function writeModFile(file: string, bytes: Uint8Array): Promise<string> {
  const directory = await ensureModsDirectory();
  const path = `${directory}/${file}`;

  if (isTauri()) await tauriWriteFile(path, bytes);
  else await writeFile(path, bytes);

  return path;
}

/**
 * Installs a `.red` file after validating that it can be read.
 *
 * @param name File name.
 * @param bytes File contents.
 * @returns The installed mod.
 * @throws {Error} When the file is not a valid `.red` archive.
 */
export async function installMod(name: string, bytes: Uint8Array): Promise<ModInfo> {
  const file = modFileName(name);

  if (bytes.byteLength === 0) throw new Error(t('error.modEmpty', { file }));

  // Parse it before writing: a broken file must never be stored and loaded on
  // the next boot.
  await parseModArchive(bytes, file.replace(/\.red$/i, ''));
  const existing = await listMods();

  await writeModFile(file, bytes);

  if (!existing.some((mod) => mod.file === file)) {
    saveModOrder([...existing.map((mod) => mod.file), file]);
  }

  logLoad(`mods: installed ${file} (${bytes.byteLength} byte(s))`);

  return {
    name: file.replace(/\.red$/i, ''),
    file,
    path: `${await modsDirectory()}/${file}`,
    size: bytes.byteLength,
    enabled: !disabledMods().includes(file),
  };
}

/**
 * Installs a mod picked with a file input.
 *
 * @param file File picked by the player.
 * @returns The installed mod.
 */
export async function installModFile(file: File): Promise<ModInfo> {
  return installMod(file.name, new Uint8Array(await file.arrayBuffer()));
}

/**
 * Enables or disables a mod.
 *
 * @param file File name.
 * @param enabled Whether the mod is enabled.
 * @returns Nothing.
 */
export function setModEnabled(file: string, enabled: boolean): void {
  const disabled = new Set(disabledMods());

  if (enabled) disabled.delete(file);
  else disabled.add(file);

  saveDisabledMods([...disabled]);
  logLoad(`mods: ${enabled ? 'enabled' : 'disabled'} ${file}`);
}

/**
 * Deletes a mod file.
 *
 * @param file File name.
 * @returns Nothing.
 */
export async function deleteMod(file: string): Promise<void> {
  const directory = await modsDirectory();
  const path = `${directory}/${file}`;

  if (isTauri()) await tauriRemove(path);
  else await removeFile(path);

  saveDisabledMods(disabledMods().filter((name) => name !== file));
  saveModOrder(readModOrder().filter((name) => name !== file));
  logLoad(`mods: deleted ${file}`);
}

/** Current state of one mod in the boot loading screen. */
export type ModLoadStatus = 'pending' | 'loading' | 'done' | 'error';

/** One mod in the boot loading screen. */
export interface ModLoadEntry {
  readonly name: string;
  readonly file: string;
  readonly status: ModLoadStatus;
  readonly error?: string;
  readonly files?: number;
  readonly documents?: number;
  readonly menuMusic?: number;
  readonly movies?: number;
}

/** Snapshot of the mod loading process. */
export interface ModLoadProgress {
  readonly mods: readonly ModLoadEntry[];
  readonly loaded: number;
  readonly failed: number;
  readonly total: number;
}

/** Options accepted by {@link loadGameMods}. */
export interface LoadGameModsOptions {
  /** Already listed enabled mods, in load order. */
  readonly mods?: readonly ModInfo[];
  /** Called before and after each mod is read and parsed. */
  readonly onProgress?: (progress: ModLoadProgress) => void;
}

/**
 * Lists the mods that will be loaded during boot.
 *
 * @returns Enabled mods in load order, or an empty list in safe mode.
 */
export async function listEnabledMods(): Promise<ModInfo[]> {
  if (isSafeMode()) {
    logLoad('mods: safe mode, skipping every mod');

    return [];
  }

  return (await listMods()).filter((mod) => mod.enabled);
}

/**
 * Reads every enabled mod archive.
 *
 * @returns Archives ready to be overlaid on the dump.
 */
export async function readEnabledModArchives(): Promise<
  Array<{ name: string; bytes: Uint8Array }>
> {
  const archives: Array<{ name: string; bytes: Uint8Array }> = [];

  for (const mod of await listEnabledMods()) {
    try {
      archives.push({ name: mod.file, bytes: await readModFile(mod.file) });
    } catch (error) {
      logLoad(`mods: could not read ${mod.file}`, error);
    }
  }

  return archives;
}

/**
 * Loads every enabled mod into memory.
 *
 * A broken archive is logged and skipped instead of preventing the game from
 * starting; the Mods tab still lists it so the player can remove it.
 *
 * @param [options] Progress callback and an optional pre-listed mod list.
 * @returns The overlay with every enabled mod applied.
 */
export async function loadGameMods(options: LoadGameModsOptions = {}): Promise<ModOverlay> {
  const mods = options.mods ?? (await listEnabledMods());
  const entries: ModLoadEntry[] = mods.map((mod) => ({
    name: mod.name,
    file: mod.file,
    status: 'pending',
  }));
  const overlay = new ModOverlay();

  const report = (): void => {
    options.onProgress?.({
      mods: entries.map((entry) => ({ ...entry })),
      loaded: entries.filter((entry) => entry.status === 'done').length,
      failed: entries.filter((entry) => entry.status === 'error').length,
      total: entries.length,
    });
  };

  report();

  for (let index = 0; index < mods.length; index += 1) {
    const mod = mods[index];

    entries[index] = { ...entries[index], status: 'loading' };
    report();

    try {
      const bytes = await readModFile(mod.file);
      const parsed = await parseModArchive(bytes, mod.name);

      overlay.add(parsed);
      entries[index] = {
        name: mod.name,
        file: mod.file,
        status: 'done',
        files: parsed.files.size,
        documents: parsed.documents.size,
        menuMusic: parsed.menuMusic.length,
        movies: parsed.movies.length,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      entries[index] = { ...entries[index], status: 'error', error: message };
      logLoad(`mods: skipping ${mod.file}`, error);
    }

    report();
  }

  if (overlay.mods.length > 0) {
    logLoad(
      `mods: ${overlay.mods.length} mod(s) loaded (${overlay.files.size} file(s), ${overlay.menuMusic.length} menu track(s))`,
    );
  }

  return overlay;
}
