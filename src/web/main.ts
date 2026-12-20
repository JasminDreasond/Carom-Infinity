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

/** Where the status line is printed. */
const status = document.querySelector<HTMLParagraphElement>('#status');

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

/**
 * Writes a line to the status area.
 *
 * @param message Message to show.
 */
function report(message: string): void {
  if (status !== null) status.textContent = message;
}

report(`Ready — ${canvas.width}x${canvas.height}. Run the builder to load a dump.`);
