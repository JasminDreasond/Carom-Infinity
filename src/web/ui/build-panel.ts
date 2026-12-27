/**
 * The "build it for me" panel of the desktop window.
 *
 * A player who installs the window has the game and not the tools, so the
 * panel offers to run the builder on the folder of the installation and shows
 * what it is doing: every line the CLI prints lands in the console below the
 * button, an error is reported in place, and a build that works presses the
 * "try again" of the page like a person would.
 *
 * @module web/ui/build-panel
 */

import { playError } from '#web/ui/sound.js';
import { buildDump, pickGameFolder } from '#web/utils/builder.js';

/**
 * Builds the line writer of a build console.
 *
 * @param output Console element, or `null` when the panel has none.
 * @returns Function that appends one line and follows the bottom.
 */
export function createBuildConsole(
  output: HTMLElement | null,
): (text: string, failure?: boolean) => void {
  return (text, failure = false) => {
    if (output === null) return;

    const line = document.createElement('span');

    line.className = failure ? 'dump__line dump__line--error' : 'dump__line';
    line.textContent = `${text}\n`;

    output.hidden = false;
    output.append(line);

    // A console that does not follow the build is a console nobody reads.
    output.scrollTop = output.scrollHeight;
  };
}

/**
 * Wires the build panel of the desktop dialog.
 *
 * @param dialog The open panel.
 * @param onBuilt Called once the archive exists and the game can be opened.
 * @returns Nothing; a dialog without the panel is a no-op.
 */
export function mountBuildPanel(dialog: HTMLDialogElement, onBuilt: () => void): void {
  const build = dialog.querySelector<HTMLButtonElement>('[data-build]');
  const retry = dialog.querySelector<HTMLButtonElement>('[data-retry]');
  const output = dialog.querySelector<HTMLElement>('[data-console]');
  const error = dialog.querySelector<HTMLElement>('[data-error]');

  if (build === null || output === null) return;

  const write = createBuildConsole(output);

  /**
   * Locks the panel while the build runs.
   *
   * @param busy Whether a build is running.
   * @returns Nothing.
   */
  const setBusy = (busy: boolean): void => {
    build.disabled = busy;
    build.textContent = busy ? 'Building…' : 'Build from the game folder…';

    if (retry !== null) retry.disabled = busy;
  };

  /**
   * Runs the builder on the folder the player picks.
   *
   * @returns Resolves when the build is over.
   */
  const run = async (): Promise<void> => {
    let game: string | undefined;

    try {
      game = await pickGameFolder();
    } catch (reason) {
      if (error !== null) {
        error.hidden = false;
        error.textContent = reason instanceof Error ? reason.message : String(reason);
      }

      void playError();
      return;
    }

    // The picker was closed: not an error, and not a reason to lose the
    // output of the build that is already on the screen.
    if (game === undefined) return;

    output.textContent = '';
    output.hidden = true;

    if (error !== null) error.hidden = true;

    setBusy(true);
    write(`> ${game}`);

    let built = false;

    try {
      await buildDump(game, (line) => write(line.line, line.error));

      write('> done');
      built = true;
    } catch (reason) {
      write(String(reason), true);

      if (error !== null) {
        error.hidden = false;
        error.textContent = 'The build failed. Try again, or choose another folder.';
      }

      void playError();
    } finally {
      setBusy(false);
    }

    // The retry is disabled while the build runs, and a click on a disabled
    // button goes nowhere: it only happens once the panel is ours again.
    if (built) onBuilt();
  };

  build.addEventListener('click', () => {
    void run();
  });
}
