/**
 * Entry point of the client.
 *
 * Everything the browser needs starts here: find the canvas, find the game,
 * report the environment, and hand the frame over to the renderer. Nothing in
 * this file knows how a level is drawn — that is `src/canvas/` — nor where the
 * data came from — that is `src/api/`.
 *
 * @module web/main
 */

import { invoke } from '@tauri-apps/api/core';
import TinyToastNotify from 'tiny-essentials/libs/html/notification/TinyToastNotify.js';

import 'tiny-essentials/css/TinyNotify.min.css';

import { setDefaultCatalogUrl } from '#api/Catalog.js';

import { installContextMenu } from '#web/input/context-menu.js';
import { installShortcuts } from '#web/input/shortcuts.js';
import { promptForDump } from '#web/ui/dump-prompt.js';
import { installErrorScreen } from '#web/ui/error-screen.js';
import { applyCursors } from '#web/utils/cursors.js';
import { forgetDump, locateDump } from '#web/utils/dump.js';
import { isTauri } from '#web/utils/environment.js';
import { openGame } from '#web/utils/game.js';

// Before anything else: from here on, a failure the client cannot recover from
// is a screen that says so, and not a black window.
const fail = installErrorScreen();

/**
 * Where the client says what it is doing.
 *
 * A toast instead of a line under the board: the page is the game, so a status
 * line would either move the canvas or sit on top of it forever.
 */
const notify = new TinyToastNotify('bottom', 'right');

/**
 * The canvas the game is drawn on.
 *
 * `index.html` owns the element, so a missing one is a broken build and not a
 * state this file has to survive.
 */
const canvas = document.querySelector<HTMLCanvasElement>('#game');

if (canvas === null) {
  throw new Error('main: <canvas id="game"> is missing from index.html.');
}

// The level server is the one thing the build knows and the page does not: it
// comes from `ricochet.config.json`, through `vite.config.ts`.
setDefaultCatalogUrl(__CATALOG_URL__);

// The page is the game: the right button belongs to the board, and the two
// keys the browser keeps for itself are the two a game needs.
installContextMenu(canvas);
installShortcuts((error) => notify.show(`Shortcut failed: ${String(error)}`));

// `__TEST_API__` is the constant `vite.config.ts` injects, and it is read
// directly (instead of through a helper) on purpose: a release build has to be
// able to drop this branch, and the chunk behind it, before it is ever
// parsed. A shipped client never carries `window.carom`.
if (__TEST_API__) {
  void import('#web/test/test-api.js').then(({ installTestApi }) => installTestApi());
}

/**
 * Boots the client.
 *
 * The game is the model: the shell asks it for what it draws and never reads
 * a game file itself.
 *
 * @param {HTMLCanvasElement} screen Canvas the game is drawn on.
 * @returns {Promise<void>}
 */
async function boot(screen: HTMLCanvasElement): Promise<void> {
  const { width, height } = screen;

  // The archive is the game: without it there is nothing to open, so the
  // shell asks for it before anything else and only once.
  const located = await locateDump();

  // Nothing to open yet: the prompt is the first thing the player has to
  // see, so show the window before waiting for an answer.
  if (located === undefined) notifyReady();

  const path = located ?? (await promptForDump());
  const game = await openGame(path).catch(async (error: unknown) => {
    // An archive the client cannot open is not the game, and keeping it would
    // fail the same way on every boot: the panel asks for another one.
    await forgetDump();

    throw error;
  });

  // The stylesheet cannot find the images on its own: they are in the dump,
  // which is not part of the repository. Handing them over is the whole
  // contract between the game and `sass/_cursors.scss`.
  //
  // A cursor is a URL, and an archive has none: until the sprites are served
  // as blobs, the theme is only for a dump that is a folder.
  if (!game.dump.isArchive) applyCursors(await game.cursors(), { root: game.root });

  notify.show(`Ready — ${width}x${height}.`);
}

/**
 * Tells the desktop window it can show itself.
 *
 * The window starts hidden (`visible: false` in `tauri.conf.json`) so the
 * player never sees a frozen frame while `boot` runs `locateDump` and
 * `openGame`.
 */
function notifyReady(): void {
  if (!isTauri()) return;

  void invoke('app_ready').catch(() => {
    // Showing the window is the last step of the boot; a failure here has
    // nothing left to show and must not replace the game with an error screen.
  });
}

boot(canvas)
  .catch((error: unknown) => {
    fail(error, 'The game could not be loaded');
  })
  .finally(notifyReady);
