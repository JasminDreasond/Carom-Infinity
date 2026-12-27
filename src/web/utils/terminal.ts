/**
 * The `--cli` bridge of the desktop executable.
 *
 * `carom-infinity --cli <command> [args]` forwards the command to the running
 * window (or to the hidden `--cli` host) through the loopback bridge in
 * `src-tauri/src/cli.rs`. The file system is the real disk, so the command
 * behaves like the Node.js CLI.
 *
 * @module web/utils/terminal
 */

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { readDir, stat } from '@tauri-apps/plugin-fs';

import { runCli } from '#builders/browser/cli.js';
import { preloadFile, registerHostEntry, resetVfs } from '#builders/browser/vfs.js';
import { hostInfo } from '#web/utils/host.js';
import { createTauriFsBackend, toVirtualPath } from '#web/utils/tauri-fs.js';

/** What the Rust side read from `std::env::args()`. */
interface CliInvocation {
  /** Arguments after `--cli`. */
  readonly args: string[];
  /** Working directory the executable was launched from. */
  readonly cwd: string;
}

/** Event emitted by the Rust bridge for every command to run. */
interface CliRunEvent {
  /** Request id used to stream the output back. */
  readonly id: number;
  /** Arguments after `--cli`. */
  readonly args: string[];
  /** Working directory the executable was launched from. */
  readonly cwd: string;
}

/** Files the CLI reads with the synchronous API. */
const SYNC_FILES = /(^|[\\/])(ricochet\.config\.json|bfgstate\.xml|user\.reg|system\.reg)$/i;

/**
 * Tells whether a path is absolute on POSIX or Windows.
 *
 * @param value Path to test.
 * @returns `true` when the path is absolute.
 */
function isAbsoluteHost(value: string): boolean {
  return value.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\');
}

/**
 * Resolves a CLI path against the working directory.
 *
 * @param cwd Working directory of the process.
 * @param input Path typed on the command line.
 * @returns The normalised host path.
 */
export function resolveHostPath(cwd: string, input: string): string {
  const combined = isAbsoluteHost(input) ? input : `${cwd.replace(/[\\/]+$/, '')}/${input}`;
  const normalized = combined.replace(/\\/g, '/');
  const drive = /^[a-zA-Z]:/.exec(normalized)?.[0] ?? '';
  const rest = drive.length > 0 ? normalized.slice(drive.length) : normalized;
  const parts: string[] = [];

  for (const part of rest.split('/')) {
    if (part.length === 0 || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }

  const prefix = drive.length > 0 ? `${drive}/` : normalized.startsWith('/') ? '/' : '';

  return `${prefix}${parts.join('/')}`;
}

/**
 * Joins a directory and a child name.
 *
 * @param directory Directory.
 * @param name Child name.
 * @returns The joined path.
 */
function joinHost(directory: string, name: string): string {
  return `${directory.replace(/[\\/]+$/, '')}/${name}`;
}

/**
 * Registers a directory and its children in the virtual file system.
 *
 * @param hostPath Directory to register.
 * @param recursive Whether to descend into subdirectories.
 * @param loadContents Whether to read every file into memory.
 * @returns Resolves when the metadata is registered.
 */
async function preloadDirectory(
  hostPath: string,
  recursive: boolean,
  loadContents: boolean,
): Promise<void> {
  registerHostEntry(toVirtualPath(hostPath), { directory: true });

  let entries;

  try {
    entries = await readDir(hostPath);
  } catch {
    return;
  }

  for (const entry of entries) {
    const child = joinHost(hostPath, entry.name);

    if (entry.isDirectory) {
      if (recursive) await preloadDirectory(child, true, loadContents);
      else registerHostEntry(toVirtualPath(child), { directory: true });
      continue;
    }

    if (!entry.isFile) continue;

    const virtual = toVirtualPath(child);

    registerHostEntry(virtual, {});

    if (loadContents || SYNC_FILES.test(child)) await preloadFile(virtual).catch(() => {});
  }
}

/**
 * Registers a path of the host file system in the virtual file system.
 *
 * @param hostPath Path to register.
 * @param recursive Whether to descend into directories.
 * @param loadContents Whether to read every file into memory.
 * @returns Resolves when the path is registered.
 */
async function preloadPath(
  hostPath: string,
  recursive: boolean,
  loadContents = false,
): Promise<void> {
  let info;

  try {
    info = await stat(hostPath);
  } catch {
    return;
  }

  if (info.isDirectory) {
    await preloadDirectory(hostPath, recursive, loadContents);
    return;
  }

  const virtual = toVirtualPath(hostPath);

  registerHostEntry(virtual, { size: info.size });

  if (loadContents || SYNC_FILES.test(hostPath)) await preloadFile(virtual).catch(() => {});
}

/**
 * Runs one command in the host file system.
 *
 * @param id Request id used to stream the output back.
 * @param args Arguments after `--cli`.
 * @param cwd Working directory the executable was launched from.
 * @returns Resolves when the command finishes.
 */
async function runRequest(id: number, args: string[], cwd: string): Promise<void> {
  let pending = '';
  let pendingError = false;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let writes: Promise<unknown> = Promise.resolve();

  const flush = (): void => {
    if (scheduled !== undefined) {
      clearTimeout(scheduled);
      scheduled = undefined;
    }

    if (pending.length === 0) return;

    const text = pending;
    const error = pendingError;

    pending = '';
    writes = writes.then(() => invoke('cli_write', { id, text, error }));
  };

  const write = (text: string, error: boolean): void => {
    if (pending.length > 0 && error !== pendingError) flush();

    pendingError = error;
    pending += text;
    scheduled ??= setTimeout(flush, 16);
  };

  try {
    resetVfs({ backend: createTauriFsBackend(), mount: '/' });
    registerHostEntry('/', { directory: true });

    // `mods pack` / `mods check` copy and read every file synchronously, so
    // the whole directory has to be in memory before the command starts.
    const loadContents =
      args[0] === 'mods' &&
      (args[1] === 'pack' || args[1] === 'check' || args.includes('--editable'));

    await preloadPath(cwd, false, loadContents);

    /** @type {Set<string>} */
    const candidates = new Set([resolveHostPath(cwd, 'game')]);

    for (const arg of args) {
      if (!arg.startsWith('-')) candidates.add(resolveHostPath(cwd, arg));

      const equals = arg.indexOf('=');

      if (equals !== -1) {
        const value = arg.slice(equals + 1);

        if (value.length > 0 && !value.startsWith('-')) {
          candidates.add(resolveHostPath(cwd, value));
        }
      }
    }

    for (const candidate of [...candidates]) {
      const prefix = /^(.*?)[\\/]drive_c(?:[\\/]|$)/i.exec(candidate)?.[1];

      if (prefix !== undefined && prefix.length > 0) {
        candidates.add(`${prefix}/user.reg`);
        candidates.add(`${prefix}/system.reg`);
      }
    }

    for (const candidate of candidates) await preloadPath(candidate, true, loadContents);

    const info = await hostInfo();
    const result = await runCli(args, {
      cwd,
      platform: info?.platform,
      home: info?.home,
      registry: info?.registry,
      onLine: (line, error) => write(`${line}\n`, error),
    });

    flush();
    await writes;
    await invoke('cli_exit', { id, code: result.code });
  } catch (error) {
    write(`${error instanceof Error ? error.message : String(error)}\n`, true);
    flush();
    await writes;
    await invoke('cli_exit', { id, code: 1 });
  }
}

/**
 * Installs the `--cli` bridge.
 *
 * @returns `true` when the executable was started with `--cli` (the game must
 *   not boot); `false` for a normal desktop run.
 */
export async function installCliBridge(): Promise<boolean> {
  let queue = Promise.resolve();

  await listen<CliRunEvent>('cli://run', (event) => {
    const { id, args, cwd } = event.payload;

    queue = queue.then(() => runRequest(id, args, cwd));
  });

  const invocation = await invoke<CliInvocation | null>('cli_mode');

  await invoke('cli_ready');

  return invocation !== null;
}
