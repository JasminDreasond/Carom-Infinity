/**
 * The developer console of the desktop window.
 *
 * It runs the whole CLI (`carom-infinity-builder`) in the webview: the parser
 * is the same, the files live in the OPFS-backed virtual file system and the
 * Tauri shell supplies the host details the licence gate needs. The desktop
 * executable is therefore enough to run every sub-command, no Node.js needed.
 *
 * @module web/ui/cli-console
 */

import { WORKSPACE } from '#builders/browser/cli.js';
import { runCli } from '#builders/browser/cli.js';
import { existsSync, mkdir, readdirSync, rm, statSync } from '#builders/browser/vfs.js';
import { hostInfo } from '#web/utils/host.js';
import { closeModal } from '#web/utils/modal.js';
import {
  addBrowserFiles,
  clearWorkspace,
  formatSize,
  listWorkspace,
  removeWorkspaceEntry,
  resolveWorkspacePath,
  saveWorkspaceFile,
} from '#web/utils/workspace.js';

/** Help section for the commands handled by the Developer CLI itself. */
const DEVELOPER_HELP = `Developer commands (sandboxed in ${WORKSPACE}):
  cd [path]              Change the current directory.
  ls [path]              List the contents of a directory.
  mkdir [-p] <path...>   Create one or more directories.
  rmdir [-r] <path...>   Remove one or more directories (-r for non-empty).
  clear                  Clear the console.`;

/**
 * Splits a command line into arguments, honouring quotes and backslashes.
 *
 * @param line Command line typed by the player.
 * @returns The arguments.
 */
export function tokenize(line: string): string[] {
  /** @type {string[]} */
  const args = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let started = false;

  for (const char of line.trim()) {
    if (escaped) {
      current += char;
      escaped = false;
      started = true;
      continue;
    }

    if (char === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }

    if (quote !== null) {
      if (char === quote) quote = null;
      else current += char;
      started = true;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }

    if (/\s/.test(char)) {
      if (started) {
        args.push(current);
        current = '';
        started = false;
      }
      continue;
    }

    current += char;
    started = true;
  }

  if (escaped) current += '\\';
  if (started || current.length > 0) args.push(current);

  return args;
}

/**
 * Shows the developer console.
 *
 * @returns Resolves when the console is closed.
 */
export async function showCliConsole(): Promise<void> {
  if (document.querySelector('.cli') !== null) return;

  const overlay = document.createElement('div');

  overlay.className = 'cli';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'cli-title');
  overlay.innerHTML = `
    <div class="cli__panel">
      <header class="cli__header">
        <h2 class="cli__title" id="cli-title">Developer CLI</h2>
        <p class="cli__subtitle">
          Every command of <code>carom-infinity-builder</code>, running in this window.
        </p>
      </header>
      <div class="cli__toolbar">
        <button type="button" class="cli__button" data-pick-files>Add files…</button>
        <button type="button" class="cli__button" data-pick-folder>Add folder…</button>
        <button type="button" class="cli__button cli__button--ghost" data-clear>Clear workspace</button>
        <span class="cli__hint">Working folder: <code>${WORKSPACE}</code></span>
        <input type="file" multiple hidden data-files />
        <input type="file" multiple webkitdirectory hidden data-folder />
      </div>
      <details class="cli__workspace">
        <summary>Workspace <span data-count>0 files</span></summary>
        <ul class="cli__files" data-files-list></ul>
      </details>
      <pre class="cli__output selectable" data-output></pre>
      <form class="cli__form" data-form>
        <span class="cli__prompt" data-prompt>workspace &gt;</span>
        <input
          class="cli__input"
          data-input
          type="text"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          placeholder="--help"
          aria-label="Command"
        />
        <button class="cli__button" type="submit">Run</button>
      </form>
    </div>
  `;

  document.body.append(overlay);

  const form = overlay.querySelector<HTMLFormElement>('[data-form]')!;
  const input = overlay.querySelector<HTMLInputElement>('[data-input]')!;
  const output = overlay.querySelector<HTMLElement>('[data-output]')!;
  const filesList = overlay.querySelector<HTMLElement>('[data-files-list]')!;
  const count = overlay.querySelector<HTMLElement>('[data-count]')!;
  const filesPicker = overlay.querySelector<HTMLInputElement>('[data-files]')!;
  const folderPicker = overlay.querySelector<HTMLInputElement>('[data-folder]')!;
  const pickFiles = overlay.querySelector<HTMLButtonElement>('[data-pick-files]')!;
  const pickFolder = overlay.querySelector<HTMLButtonElement>('[data-pick-folder]')!;
  const clear = overlay.querySelector<HTMLButtonElement>('[data-clear]')!;
  const prompt = overlay.querySelector<HTMLElement>('[data-prompt]')!;
  const history: string[] = [];
  let historyIndex = 0;
  let busy = false;
  let cwd = WORKSPACE;

  /**
   * Updates the prompt with the current directory.
   *
   * @returns void
   */
  const updatePrompt = (): void => {
    const relative = cwd === WORKSPACE ? '' : cwd.slice(WORKSPACE.length + 1);

    prompt.textContent = relative.length === 0 ? 'workspace >' : `workspace/${relative} >`;
    prompt.title = cwd;
  };

  /** Text waiting to be painted on the next animation frame. */
  let pending = '';
  let pendingError = false;
  let scheduled = false;

  /**
   * Appends the buffered output to the console.
   *
   * @returns void
   */
  const flush = (): void => {
    scheduled = false;

    if (pending.length === 0) return;

    const line = document.createElement('span');

    line.className = pendingError ? 'cli__line cli__line--error' : 'cli__line';
    line.textContent = pending;
    pending = '';
    output.append(line);
    output.scrollTop = output.scrollHeight;
  };

  /**
   * Appends text to the console, batching DOM updates per frame.
   *
   * @param text Text to print.
   * @param error Whether the line is an error.
   * @returns void
   */
  const write = (text: string, error = false): void => {
    if (pending.length > 0 && error !== pendingError) flush();

    pendingError = error;
    pending += text.endsWith('\n') ? text : `${text}\n`;

    if (!scheduled) {
      scheduled = true;
      window.requestAnimationFrame(flush);
    }
  };

  /**
   * Rebuilds the workspace file list.
   *
   * @returns void
   */
  const refresh = (): void => {
    const entries = listWorkspace();
    const files = entries.filter((entry) => !entry.directory);

    count.textContent = `${files.length} file(s)`;
    filesList.replaceChildren();

    if (entries.length === 0) {
      const empty = document.createElement('li');

      empty.className = 'cli__file cli__file--empty';
      empty.textContent = 'The workspace is empty. Add files or a folder to start.';
      filesList.append(empty);
      return;
    }

    for (const entry of entries) {
      const item = document.createElement('li');
      const name = document.createElement('button');
      const remove = document.createElement('button');
      const save = document.createElement('button');

      item.className = 'cli__file';
      name.type = 'button';
      name.className = 'cli__file-name';
      name.textContent = entry.directory ? `${entry.path}/` : entry.path;
      name.title = `Insert ${WORKSPACE}/${entry.path}`;
      name.addEventListener('click', () => {
        input.value = `${input.value}${input.value.endsWith(' ') || input.value.length === 0 ? '' : ' '}${WORKSPACE}/${entry.path}`;
        input.focus();
      });
      item.append(name);

      if (!entry.directory) {
        const size = document.createElement('span');

        size.className = 'cli__file-size';
        size.textContent = formatSize(entry.size);
        item.append(size);

        save.type = 'button';
        save.className = 'cli__file-action';
        save.textContent = 'Save';
        save.addEventListener('click', () => {
          void saveWorkspaceFile(entry.path).catch((error: unknown) => {
            write(error instanceof Error ? error.message : String(error), true);
          });
        });
        item.append(save);
      }

      remove.type = 'button';
      remove.className = 'cli__file-action';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => {
        void removeWorkspaceEntry(entry.path).then(refresh);
      });
      item.append(remove);
      filesList.append(item);
    }
  };

  /**
   * Runs a command line.
   *
   * @param line Command line to run.
   * @returns Resolves when the command is over.
   */
  const run = async (line: string): Promise<void> => {
    const argv = tokenize(line);

    if (argv.length === 0) return;

    const command = argv[0].toLowerCase();

    if (command === 'clear') {
      pending = '';
      pendingError = false;
      output.replaceChildren();
      return;
    }

    if (command === 'cd') {
      try {
        const target = resolveWorkspacePath(cwd, argv[1] ?? WORKSPACE);
        const stats = statSync(target);

        if (!stats.isDirectory()) {
          write(`cd: not a directory: ${target}`, true);
          return;
        }

        cwd = target;
        updatePrompt();
      } catch (error) {
        write(error instanceof Error ? error.message : String(error), true);
      }

      return;
    }

    if (command === 'ls') {
      try {
        const targets = argv.length > 1 ? argv.slice(1) : ['.'];

        for (const raw of targets) {
          const target = resolveWorkspacePath(cwd, raw);
          const stats = statSync(target);

          if (!stats.isDirectory()) {
            write(target, false);
            continue;
          }

          const entries = (
            readdirSync(target, { withFileTypes: true }) as Array<{
              name: string;
              isDirectory: () => boolean;
            }>
          ).sort((left, right) => left.name.localeCompare(right.name));

          if (targets.length > 1) write(`${raw}:`, false);
          for (const entry of entries) {
            write(entry.isDirectory() ? `${entry.name}/` : entry.name, false);
          }
        }
      } catch (error) {
        write(error instanceof Error ? error.message : String(error), true);
      }

      return;
    }

    if (command === 'mkdir') {
      const paths = argv.slice(1).filter((arg) => arg !== '-p' && arg !== '--parents');

      if (paths.length === 0) {
        write('mkdir: missing operand', true);
        return;
      }

      try {
        for (const raw of paths) {
          const target = resolveWorkspacePath(cwd, raw);

          if (existsSync(target)) {
            if (!statSync(target).isDirectory()) {
              throw new Error(`mkdir: cannot create directory '${raw}': File exists`);
            }

            continue;
          }

          await mkdir(target, { recursive: true });
        }
      } catch (error) {
        write(error instanceof Error ? error.message : String(error), true);
      }

      return;
    }

    if (command === 'rmdir' || command === 'rm') {
      const args = argv.slice(1);
      const recursive = args.some((arg) => arg === '-r' || arg === '-rf' || arg === '--recursive');
      const paths = args.filter((arg) => !arg.startsWith('-'));

      if (paths.length === 0) {
        write(`${command}: missing operand`, true);
        return;
      }

      try {
        for (const raw of paths) {
          const target = resolveWorkspacePath(cwd, raw);

          if (target === WORKSPACE) {
            throw new Error(`${command}: refusing to remove ${WORKSPACE}`);
          }

          const stats = statSync(target);

          if (!stats.isDirectory()) {
            throw new Error(`${command}: failed to remove '${raw}': Not a directory`);
          }

          if (!recursive && (readdirSync(target) as unknown[]).length > 0) {
            throw new Error(`${command}: failed to remove '${raw}': Directory not empty`);
          }

          await rm(target, { recursive: true, force: false });

          if (cwd === target || cwd.startsWith(`${target}/`)) {
            cwd = WORKSPACE;
            updatePrompt();
          }
        }
      } catch (error) {
        write(error instanceof Error ? error.message : String(error), true);
      }

      return;
    }

    write(`> ${line}`, false);
    busy = true;
    input.disabled = true;

    try {
      const info = await hostInfo();
      const result = await runCli(argv, {
        cwd,
        platform: info?.platform,
        home: info?.home,
        registry: info?.registry,
        helpFooter: DEVELOPER_HELP,
        onLine: (text, error) => {
          // The command already echoes its own lines; the output is printed
          // as it arrives so long builds do not look frozen.
          if (text.length > 0) write(text, error);
        },
      });

      if (result.code !== 0 && result.output.length === 0)
        write(`Exited with code ${result.code}`, true);
    } catch (error) {
      write(error instanceof Error ? error.message : String(error), true);
    } finally {
      flush();
      busy = false;
      input.disabled = false;
      input.focus();
      refresh();
    }
  };

  /**
   * Closes the console.
   *
   * @returns void
   */
  const close = (): void => {
    window.removeEventListener('keydown', onKeyDown, true);
    closeModal(overlay, () => overlay.remove());
  };

  /**
   * Handles the console shortcuts.
   *
   * @param event Keyboard event.
   * @returns void
   */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;

    const line = input.value.trim();

    if (line.length === 0) return;

    history.push(line);
    historyIndex = history.length;
    input.value = '';
    void run(line);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

    if (history.length === 0) return;

    event.preventDefault();

    if (event.key === 'ArrowUp') historyIndex = Math.max(0, historyIndex - 1);
    else historyIndex = Math.min(history.length, historyIndex + 1);

    input.value = history[historyIndex] ?? '';
  });

  pickFiles.addEventListener('click', () => filesPicker.click());
  pickFolder.addEventListener('click', () => folderPicker.click());

  const accept = async (picked: FileList | null): Promise<void> => {
    if (picked === null || picked.length === 0) return;

    const added = await addBrowserFiles(picked);

    write(`Added ${added} file(s) to ${WORKSPACE}.`, false);
    refresh();
  };

  filesPicker.addEventListener('change', () => {
    void accept(filesPicker.files).then(() => {
      filesPicker.value = '';
    });
  });

  folderPicker.addEventListener('change', () => {
    void accept(folderPicker.files).then(() => {
      folderPicker.value = '';
    });
  });

  clear.addEventListener('click', () => {
    void clearWorkspace().then(() => {
      cwd = WORKSPACE;
      updatePrompt();
      write('Workspace cleared.', false);
      refresh();
    });
  });

  window.addEventListener('keydown', onKeyDown, true);
  updatePrompt();
  refresh();

  write('Carom Infinity developer CLI. Type --help for the available commands.', false);
  write(`Files added here are available under ${WORKSPACE}.`, false);
  window.requestAnimationFrame(() => input.focus({ preventScroll: true }));
}
