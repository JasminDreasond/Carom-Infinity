/**
 * What the client shows when it has no game to play.
 *
 * The client ships no assets, so the first run of a fresh installation has
 * nothing to open. The two platforms answer that differently, because they can:
 *
 * - the **desktop window** offers to build `r-dump.dat` from the folder the
 *   game is installed in, and to look again;
 * - a **tab** cannot read the disk at all, so it asks for the file once,
 *   stores it in the origin private file system and never asks again.
 *
 * Both resolve with the path of the archive, so the caller only has one thing
 * to do with the answer.
 *
 * @module web/ui/dump-prompt
 */

import { createBuildConsole, mountBuildPanel } from '#web/ui/build-panel.js';
import { playError } from '#web/ui/sound.js';
import {
  DUMP_FILE,
  dumpDirectory,
  installDump,
  installDumpBytes,
  locateDump,
} from '#web/utils/dump.js';
import { isTauri, notifyReady } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';

/** Text of the panel the desktop window shows. */
const DESKTOP_PANEL = `
  <h2 class="dump__title">Game data not found</h2>
  <p class="dump__text">
    Carom Infinity ships no game assets. It plays the <code>${DUMP_FILE}</code>
    your own copy of the game produced.
  </p>
  <p class="dump__text">
    Point the client at the folder the game is installed in and it will build
    the archive for you, or put a <code>${DUMP_FILE}</code> in:
  </p>
  <p class="dump__text">
    <code class="selectable" data-dump-directory>…</code>
  </p>
  <p class="dump__text dump__text--hint" data-hint></p>
  <div class="dump__actions">
    <button type="button" class="dump__button dump__button--ghost" data-retry>Try again</button>
    <button type="button" class="dump__button" data-build>Build from the game folder…</button>
  </div>
  <pre class="dump__console selectable" data-console hidden></pre>
  <p class="dump__text dump__text--error selectable" data-error hidden></p>
`;

/** Text of the panel a tab shows, which can take the file itself. */
function browserPanel(): string {
  const build = __BROWSER_BUILD__
    ? `
  <div class="dump__actions">
    <button type="button" class="dump__button" data-build-folder>Build from the game folder…</button>
    <input type="file" webkitdirectory multiple hidden data-folder />
  </div>
  <pre class="dump__console selectable" data-console hidden></pre>
  <p class="dump__text dump__text--hint" data-build-status hidden></p>
`
    : '';

  return `
  <h2 class="dump__title">Game data not found</h2>
  <p class="dump__text">
    Carom Infinity ships no game assets. Choose the <code>${DUMP_FILE}</code>
    your own copy of the game produced${__BROWSER_BUILD__ ? ' or build it from the game folder' : ''}.
  </p>
  <label class="dump__drop" data-drop>
    <input type="file" accept=".dat,application/octet-stream" data-file />
    <span class="dump__drop-label">Choose ${DUMP_FILE}</span>
    <span class="dump__drop-hint">or drop it here</span>
  </label>
  ${build}
  <p class="dump__text dump__text--hint">
    The file is stored on your computer, in this browser. Nothing is uploaded:
    the game never leaves your machine.
  </p>
  <p class="dump__text dump__text--error selectable" data-error hidden></p>
`;
}

/**
 * Shows a panel until the client has an archive to play.
 *
 * @returns The path to open the game with.
 */
export async function promptForDump(): Promise<string> {
  logLoad('dump: asking the player for the archive');

  // Show the window before building the panel: on WebKitGTK an open modal
  // dialog on a still-hidden window freezes the window until the first IPC
  // round-trip finishes.
  await notifyReady();
  await new Promise<void>((resolve) => {
    const fallback = window.setTimeout(resolve, 50);

    window.requestAnimationFrame(() => {
      window.clearTimeout(fallback);
      resolve();
    });
  });

  const dialog = document.createElement('dialog');

  dialog.className = 'dump';
  dialog.innerHTML = isTauri() ? DESKTOP_PANEL : browserPanel();

  document.body.append(dialog);
  dialog.showModal();

  // Only the desktop window can read a folder, and only the desktop window
  // has a builder to run.
  let ready: Promise<void> = Promise.resolve();

  if (isTauri()) {
    mountBuildPanel(dialog, () => {
      dialog.querySelector<HTMLButtonElement>('[data-retry]')?.click();
    });

    ready = showDumpDirectory(dialog);
  }

  // A window with no game in it is a failure, and it sounds like one. Wait for
  // the panel to show its directory and paint it before starting the audio
  // backend, which can be slow (or hang) while it probes the devices.
  void ready.finally(() => {
    window.requestAnimationFrame(() => void playError());
  });

  try {
    return isTauri() ? await askOnDesktop(dialog) : await askInBrowser(dialog);
  } finally {
    dialog.close();
    dialog.remove();
  }
}

/**
 * Writes the folder the archive is read from into the panel.
 *
 * @param dialog The open panel.
 * @returns Resolves once the path has been filled in, when it can be.
 */
async function showDumpDirectory(dialog: HTMLDialogElement): Promise<void> {
  const target = dialog.querySelector<HTMLElement>('[data-dump-directory]');

  if (target === null) return;

  try {
    target.textContent = (await dumpDirectory()) ?? '…';
  } catch (reason) {
    target.textContent = reason instanceof Error ? reason.message : String(reason);
  }
}

/**
 * Waits for the player to drop the archive next to the executable.
 *
 * @param dialog The open panel.
 * @returns The path of the archive, once it is there.
 */
function askOnDesktop(dialog: HTMLDialogElement): Promise<string> {
  const hint = dialog.querySelector<HTMLElement>('[data-hint]');
  const retry = dialog.querySelector<HTMLButtonElement>('[data-retry]');

  return new Promise((resolve) => {
    retry?.addEventListener('click', () => {
      void locateDump().then(
        (found) => {
          if (found !== undefined) {
            resolve(found);
            return;
          }

          // The folder is not there, or the build did not leave anything
          // behind: the panel stays where it was, says why, and the player
          // starts over.
          showProblem(hint, `Still no ${DUMP_FILE} there.`);
        },
        (reason: unknown) => {
          showProblem(hint, reason instanceof Error ? reason.message : String(reason));
        },
      );
    });
  });
}

/**
 * Reports a problem in the panel, and sounds like one.
 *
 * @param hint Line that carries the message, when the panel has one.
 * @param message What to say.
 * @returns Nothing.
 */
function showProblem(hint: HTMLElement | null, message: string): void {
  if (hint !== null) hint.textContent = message;

  void playError();
}

/**
 * Reads the archive the player picks, and stores it for the next visit.
 *
 * @param dialog The open panel.
 * @returns The path of the archive, once it is stored.
 */
function askInBrowser(dialog: HTMLDialogElement): Promise<string> {
  const input = dialog.querySelector<HTMLInputElement>('[data-file]');
  const drop = dialog.querySelector<HTMLElement>('[data-drop]');
  const error = dialog.querySelector<HTMLElement>('[data-error]');
  const folderInput = dialog.querySelector<HTMLInputElement>('[data-folder]');
  const buildButton = dialog.querySelector<HTMLButtonElement>('[data-build-folder]');
  const status = dialog.querySelector<HTMLElement>('[data-build-status]');
  const output = dialog.querySelector<HTMLElement>('[data-console]');
  const write = createBuildConsole(output);

  return new Promise((resolve) => {
    let building = false;

    /**
     * Locks the file pickers and the drop zone while a build is running.
     *
     * @param busy Whether a build is running.
     * @returns Nothing.
     */
    const setBuilding = (busy: boolean): void => {
      building = busy;

      if (input !== null) input.disabled = busy;
      if (folderInput !== null) folderInput.disabled = busy;
      if (buildButton !== null) buildButton.disabled = busy;

      if (drop !== null) {
        drop.classList.toggle('dump__drop--disabled', busy);
        drop.setAttribute('aria-disabled', String(busy));
      }

      if (busy) dialog.classList.remove('dump--over');
    };

    /**
     * Reports a failure in the panel.
     *
     * @param reason Error or message.
     * @returns Nothing.
     */
    const fail = (reason: unknown): void => {
      if (error !== null) {
        error.hidden = false;
        error.textContent = reason instanceof Error ? reason.message : String(reason);
      }

      void playError();
    };

    /**
     * Stores the file and opens the game with it.
     *
     * @param file The archive the player chose, by picking it or dropping it.
     * @returns Nothing.
     */
    const accept = (file: File | undefined): void => {
      if (file === undefined || building) return;

      logLoad('dump: file selected', file.name);

      if (error !== null) error.hidden = true;

      installDump(file).then(resolve, (reason: unknown) => {
        // A file that is not the archive is not a dead end: the panel goes
        // back to the start, with the reason, and the player picks again.
        logLoad('dump: could not use the selected file', reason);

        if (input !== null) input.value = '';

        fail(reason);
      });
    };

    input?.addEventListener('change', () => accept(input.files?.[0]));
    acceptDrop(dialog, accept, () => building);

    buildButton?.addEventListener('click', () => folderInput?.click());

    folderInput?.addEventListener('change', () => {
      const files = folderInput.files;

      if (files === null || files.length === 0 || building) return;

      setBuilding(true);
      if (error !== null) error.hidden = true;
      if (output !== null) {
        output.textContent = '';
        output.hidden = true;
      }

      if (status !== null) {
        status.hidden = false;
        status.classList.remove('dump__text--error');
        status.textContent = `Building ${DUMP_FILE}…`;
      }

      const folder = (files[0]?.webkitRelativePath ?? '').split('/')[0] || files[0]?.name;

      if (folder !== undefined && folder.length > 0) write(`> ${folder}`);

      void (async () => {
        try {
          const { buildDumpFromFiles } = await import('#web/utils/web-builder.js');
          const bytes = await buildDumpFromFiles(files, (line) => {
            logLoad('build:', line.line);
            write(line.line, line.error);
          });

          write('> done');

          if (status !== null) status.textContent = `Saving ${DUMP_FILE}…`;

          const path = await installDumpBytes(DUMP_FILE, bytes);

          resolve(path);
        } catch (reason) {
          logLoad('dump: browser build failed', reason);
          write(reason instanceof Error ? reason.message : String(reason), true);

          if (status !== null) status.hidden = true;

          fail(reason);
        } finally {
          setBuilding(false);
          if (folderInput !== null) folderInput.value = '';
        }
      })();
    });
  });
}

/**
 * Accepts the archive dropped anywhere on the panel.
 *
 * The default of the browser for a file dropped on a page is to open it, which
 * would replace the game with a download, so every one of the four events says
 * no and the panel lights up while the file is over it.
 *
 * @param dialog The open panel.
 * @param onFile Called with the file that was dropped.
 * @param isDisabled Whether the drop zone is locked by a running build.
 * @returns Nothing.
 */
function acceptDrop(
  dialog: HTMLDialogElement,
  onFile: (file: File | undefined) => void,
  isDisabled: () => boolean = () => false,
): void {
  /**
   * @param {DragEvent} event The drag event.
   * @returns {void}
   */
  const over = (event: DragEvent): void => {
    event.preventDefault();

    if (isDisabled()) return;

    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';

    dialog.classList.add('dump--over');
  };

  window.addEventListener('dragenter', over);
  window.addEventListener('dragover', over);

  window.addEventListener('dragleave', (event) => {
    // `relatedTarget` is only null when the pointer left the window: every
    // child the pointer crosses fires its own `dragleave`.
    if (event.relatedTarget === null) dialog.classList.remove('dump--over');
  });

  window.addEventListener('drop', (event) => {
    event.preventDefault();
    dialog.classList.remove('dump--over');

    if (isDisabled()) return;

    onFile(event.dataTransfer?.files[0]);
  });
}
