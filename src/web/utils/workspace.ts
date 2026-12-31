/**
 * The virtual folder the browser CLI works on.
 *
 * The CLI runs against `node:fs`, which Vite maps to the OPFS-backed virtual
 * file system. This module is the bridge between the pickers of the window and
 * that tree: files are mounted lazily under `/workspace` and the output of a
 * command can be saved back to the disk.
 *
 * @module web/utils/workspace
 */

import { formatBytes } from 'tiny-essentials/basics/simpleMath';

import {
  existsSync,
  mkdir,
  mountFile,
  readdirSync,
  readFile,
  rm,
  statSync,
  WORKSPACE,
} from '#builders/browser/vfs.js';
import { t } from '#web/i18n/index.js';
import { isTauri } from '#web/utils/environment.js';

/** Root of the virtual folder. */
export { WORKSPACE };

/**
 * Resolves a path against the current directory, keeping it inside the
 * workspace.
 *
 * @param {string} cwd Current directory inside the workspace.
 * @param {string} input Path typed by the player.
 * @returns {string} The normalised absolute path inside the workspace.
 * @throws {Error} When the resolved path escapes the workspace.
 */
export function resolveWorkspacePath(cwd: string, input: string): string {
  const base = input.startsWith('/') ? input : `${cwd.replace(/\/+$/, '')}/${input}`;
  const parts: string[] = [];

  for (const part of base.split('/')) {
    if (part.length === 0 || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }

  const resolved = `/${parts.join('/')}`;

  if (resolved !== WORKSPACE && !resolved.startsWith(`${WORKSPACE}/`)) {
    throw new Error(t('error.workspaceOutside', { input, workspace: WORKSPACE }));
  }

  return resolved;
}

/** One file or folder of the workspace. */
export interface WorkspaceEntry {
  /** Path relative to {@link WORKSPACE}. */
  readonly path: string;
  /** Size in bytes, or `0` for directories. */
  readonly size: number;
  /** Whether the entry is a directory. */
  readonly directory: boolean;
}

/** Pattern of the files the licence gate reads synchronously. */
const SYNC_FILES = /(^|\/)(bfgstate\.xml|user\.reg|system\.reg)$/i;

/**
 * Makes sure the workspace folder exists.
 *
 * @returns Resolves once `/workspace` can be written to.
 */
export async function ensureWorkspace(): Promise<void> {
  if (!existsSync(WORKSPACE)) await mkdir(WORKSPACE, { recursive: true });
}

/**
 * Lists the workspace recursively.
 *
 * @returns Every entry, sorted by path.
 */
export function listWorkspace(): WorkspaceEntry[] {
  /** @type {WorkspaceEntry[]} */
  const entries: WorkspaceEntry[] = [];

  /**
   * Walks a folder.
   *
   * @param relative Directory relative to the workspace.
   * @returns void
   */
  const visit = (relative: string): void => {
    const current = relative.length === 0 ? WORKSPACE : `${WORKSPACE}/${relative}`;
    let names: Array<string | { name: string }>;

    try {
      names = readdirSync(current, { withFileTypes: true }) as Array<{ name: string }>;
    } catch {
      return;
    }

    for (const entry of names) {
      const name = typeof entry === 'string' ? entry : entry.name;
      const child = relative.length === 0 ? name : `${relative}/${name}`;
      const stats = statSync(`${WORKSPACE}/${child}`);

      if (stats.isDirectory()) {
        entries.push({ path: child, size: 0, directory: true });
        visit(child);
      } else {
        entries.push({ path: child, size: stats.size, directory: false });
      }
    }
  };

  if (existsSync(WORKSPACE)) visit('');

  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Mounts a picked file in the workspace.
 *
 * @param file File chosen by the player.
 * @param relative Path inside the workspace.
 * @returns Resolves once the file is readable.
 */
async function mountPicked(file: File, relative: string): Promise<void> {
  const target = `${WORKSPACE}/${relative.replace(/^\/+/, '')}`;

  mountFile(target, {
    size: file.size,
    loader: async () => new Uint8Array(await file.arrayBuffer()),
  });

  // The licence gate reads its receipts with the synchronous API, so the few
  // files it cares about are materialised right away.
  if (SYNC_FILES.test(relative)) await readFile(target);
}

/**
 * Adds the files of an `<input type="file">` to the workspace.
 *
 * @param files Files picked by the player.
 * @returns Number of files added.
 */
export async function addBrowserFiles(files: FileList | File[]): Promise<number> {
  await ensureWorkspace();

  let count = 0;

  for (const file of Array.from(files)) {
    const relative =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;

    await mountPicked(file, relative);
    count += 1;
  }

  return count;
}

/**
 * Removes a file or folder from the workspace.
 *
 * @param relative Path relative to the workspace.
 * @returns Resolves once the entry is gone.
 */
export async function removeWorkspaceEntry(relative: string): Promise<void> {
  const target = resolveWorkspacePath(WORKSPACE, relative);

  if (target === WORKSPACE) {
    throw new Error(t('error.workspaceRemoveRoot', { workspace: WORKSPACE }));
  }

  await rm(target, { recursive: true, force: true });
}

/**
 * Removes everything from the workspace.
 *
 * @returns Resolves once the workspace is empty.
 */
export async function clearWorkspace(): Promise<void> {
  await rm(WORKSPACE, { recursive: true, force: true });
  await ensureWorkspace();
}

/**
 * Reads a workspace file.
 *
 * @param relative Path relative to the workspace.
 * @returns The file bytes.
 */
export async function readWorkspaceFile(relative: string): Promise<Uint8Array> {
  const data = await readFile(`${WORKSPACE}/${relative}`);

  return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}

/**
 * Saves a workspace file to the disk of the machine.
 *
 * @param relative Path relative to the workspace.
 * @returns Resolves when the file was saved or the dialog was closed.
 */
export async function saveWorkspaceFile(relative: string): Promise<void> {
  const bytes = await readWorkspaceFile(relative);
  const name = relative.slice(relative.lastIndexOf('/') + 1);

  if (isTauri()) {
    const [{ save }, { writeFile }] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);

    const target = await save({ defaultPath: name });

    if (target === null) return;

    await writeFile(target, bytes);
    return;
  }

  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
  const link = document.createElement('a');

  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Formats a byte count for the workspace list.
 *
 * @param bytes Size in bytes.
 * @returns Human readable size.
 */
export function formatSize(bytes: number): string {
  const formatted = formatBytes(bytes, 1);

  return formatted.value === null || formatted.unit === null
    ? `${bytes} B`
    : `${formatted.value} ${formatted.unit}`;
}
