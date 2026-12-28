import { resetCursors } from '#web/utils/cursors.js';
import { startSafeMode } from '#web/utils/safe-mode.js';

/**
 * The screen of last resort.
 *
 * Everything above this module is allowed to fail: a bundle that does not
 * parse, a dump from another version, a browser without `OPFS`. When one of
 * them does, the client stops being a game and becomes this: what happened, in
 * a form the player can copy into a bug report, over everything else.
 *
 * It is installed first thing in `main.ts` and it never throws: a screen that
 * fails to render is worse than no screen at all.
 *
 * @module web/ui/error-screen
 */

/** What a screen reader says, and what the panel is titled. */
const TITLE = 'The client stopped working';

/**
 * Everything the client knows about a failure, as text.
 *
 * @param error What was thrown.
 * @param title What the client was doing.
 * @returns The report, one detail per line.
 */
export function formatError(error: unknown, title: string = TITLE): string {
  const details = [
    `Carom Infinity — ${title}`,
    new Date().toISOString(),
    globalThis.navigator?.userAgent ?? 'unknown browser',
    globalThis.location?.href ?? 'unknown page',
    '',
  ];

  if (error instanceof Error) {
    details.push(`${error.name}: ${error.message}`);

    if (error.stack !== undefined) details.push('', error.stack);
  } else {
    details.push(String(error));
  }

  return details.join('\n');
}

/**
 * Builds the panel.
 *
 * @param report What to show.
 * @returns The element, ready to be added to the page.
 */
function buildPanel(report: string): HTMLElement {
  const screen = document.createElement('div');

  screen.className = 'crash';
  screen.setAttribute('role', 'alertdialog');
  screen.setAttribute('aria-modal', 'true');
  screen.innerHTML = `
    <div class="crash__panel">
      <h1 class="crash__title">${TITLE}</h1>
      <p class="crash__text">
        The client hit an error it could not recover from, so it stopped. Your
        saved game is not affected.
      </p>
      <p class="crash__text crash__text--hint">
        Copy the details below and send them to the developers: they say what
        broke, and where.
      </p>
      <pre class="crash__log" tabindex="0"></pre>
      <div class="crash__actions">
        <button type="button" class="crash__button" data-copy>Copy details</button>
        <button type="button" class="crash__button crash__button--ghost" data-safe-mode>
          Start in safe mode
        </button>
        <button type="button" class="crash__button crash__button--ghost" data-reload>
          Reload
        </button>
      </div>
    </div>
  `;

  const log = screen.querySelector<HTMLElement>('.crash__log');

  if (log !== null) log.textContent = report;

  return screen;
}

/**
 * Shows the failure over everything else.
 *
 * @param error What was thrown.
 * @param title What the client was doing.
 * @returns The panel that was added to the page.
 */
export function showError(error: unknown, title: string = TITLE): HTMLElement {
  const report = formatError(error, title);

  // The error screen belongs to the operating system: drop the game's cursors
  // so the player always has a pointer to click the buttons.
  resetCursors();

  // The panel is for the player, and it flattens the error into text. The
  // console gets the object itself, unflattened, because that is what a
  // developer needs to see the frame that actually broke.
  // eslint-disable-next-line no-console
  console.error(`[carom] ${title}`, error);

  const existing = document.querySelector<HTMLElement>('.crash');

  // A failure that happens while the panel is up is a detail of the first
  // one, not a second window: the first one wins.
  if (existing !== null) return existing;

  const screen = buildPanel(report);

  screen.querySelector('[data-copy]')?.addEventListener('click', (event) => {
    const button = event.currentTarget as HTMLButtonElement;

    void navigator.clipboard.writeText(report).then(
      () => {
        button.textContent = 'Copied';
      },
      () => {
        button.textContent = 'Select the text above';
      },
    );
  });

  screen.querySelector('[data-reload]')?.addEventListener('click', () => {
    window.location.reload();
  });

  screen.querySelector('[data-safe-mode]')?.addEventListener('click', () => {
    startSafeMode();
  });

  document.body.append(screen);

  return screen;
}

/**
 * Takes over every error the client can still catch.
 *
 * @returns The function that shows the panel, for a caller that wants to
 *   report a failure it caught itself.
 */
export function installErrorScreen(): (error: unknown, title?: string) => void {
  const fail = (error: unknown, title?: string): HTMLElement => showError(error, title);

  window.addEventListener('error', (event) => {
    // A resource that fails to load has no error object, only a target.
    fail(event.error ?? event.message);
  });

  window.addEventListener('unhandledrejection', (event) => {
    fail(event.reason);
  });

  return fail;
}
