/**
 * Entry point of the client.
 *
 * Everything the browser needs starts here: find the canvas, report the
 * environment, and hand the frame over to the renderer. Nothing in this file
 * knows how a level is drawn — that is `src/canvas/` — nor where the data came
 * from — that is `src/api/`.
 *
 * @module web/main
 */

import TinyToastNotify from 'tiny-essentials/libs/html/notification/TinyToastNotify.js';

import 'tiny-essentials/css/TinyNotify.min.css';

import { setDefaultCatalogUrl } from '#api/Catalog.js';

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

// `__TEST_API__` is the constant `vite.config.ts` injects, and it is read
// directly (instead of through a helper) on purpose: a release build has to be
// able to drop this branch, and the chunk behind it, before it is ever
// parsed. A shipped client never carries `window.carom`.
if (__TEST_API__) {
  void import('#web/test/test-api.js').then(({ installTestApi }) => installTestApi());
}

notify.show(`Ready — ${canvas.width}x${canvas.height}. Run the builder to load a dump.`);
