/**
 * The main loading screen of the game.
 *
 * It uses the game's own `Splash.png` as its background, animates the ball
 * from `Selectable Player Balls/Ball.png` over the board and fades out when the
 * preload finishes.
 *
 * @module web/ui/loading-screen
 */

import type { Game } from '#api/Game.js';

import { logLoad } from '#web/utils/log.js';
import { spriteUrl, spriteUrlByKey } from '#web/utils/sprites.js';

/** Handle of the screen currently covering the page. */
export interface LoadingScreen {
  /**
   * Updates the progress bar and its label.
   *
   * @param label What is being loaded.
   * @param loaded Items finished so far.
   * @param total Items to load in total.
   * @returns Nothing.
   */
  update(label: string, loaded: number, total: number): void;
  /** Fades the screen out and removes it from the document. */
  done(): Promise<void>;
}

/** Duration of the fade out, matching `_loading.scss`. */
const FADE_MS = 320;

/** Finds the ball used by the loading screen, with a few fallbacks. */
async function loadBall(game: Game): Promise<string | undefined> {
  const direct = await spriteUrl(game, 'Ball/Selectable Player Balls/Ball');
  if (direct !== undefined) return direct;

  const keys = await game.keys('sprites');
  const fallback =
    keys.find((key) => key.toLowerCase() === 'ball/selectable player balls/default') ??
    keys.find((key) => /selectable player balls\/ball(\.|$)/i.test(key)) ??
    keys.find((key) => /selectable player balls\//i.test(key));

  if (fallback === undefined) {
    logLoad('loading: no ball sprite found in the dump');
    return undefined;
  }

  logLoad(`loading: using "${fallback}" as the ball`);

  return spriteUrlByKey(game, fallback);
}

/**
 * Mounts the loading screen over the page.
 *
 * @param game Game whose dump holds the splash art.
 * @returns The handle used to update and dismiss it.
 */
export async function createLoadingScreen(game: Game): Promise<LoadingScreen> {
  const [splash, ball] = await Promise.all([
    spriteUrl(game, 'Splash Screens/Splash'),
    loadBall(game),
  ]);

  if (ball === undefined) logLoad('loading: ball sprite is missing');

  const screen = document.createElement('div');
  const background = document.createElement('img');
  const board = document.createElement('div');
  const spinner = document.createElement('img');
  const title = document.createElement('p');
  const bar = document.createElement('div');
  const fill = document.createElement('div');
  const label = document.createElement('p');

  screen.className = 'loading';
  screen.setAttribute('role', 'status');
  screen.setAttribute('aria-live', 'polite');
  screen.setAttribute('aria-busy', 'true');

  background.className = 'loading__splash';
  background.alt = '';
  if (splash !== undefined) background.src = splash;

  board.className = 'loading__board';

  spinner.className = 'loading__ball';
  spinner.alt = '';
  if (ball !== undefined) spinner.src = ball;

  title.className = 'loading__title';
  title.textContent = 'Loading...';

  bar.className = 'loading__track';
  fill.className = 'loading__bar';
  bar.append(fill);

  label.className = 'loading__label';
  label.textContent = 'Preparing…';

  board.append(spinner, title, bar, label);
  screen.append(background, board);
  document.body.append(screen);

  await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  screen.classList.add('loading--visible');

  let finished = false;

  return {
    update(message: string, loaded: number, total: number): void {
      if (finished) return;

      const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;

      fill.style.width = `${percent}%`;
      label.textContent = message;
      screen.setAttribute('aria-valuenow', String(percent));
    },
    async done(): Promise<void> {
      if (finished) return;
      finished = true;

      screen.classList.remove('loading--visible');
      screen.classList.add('loading--done');
      await new Promise((resolve) => window.setTimeout(resolve, FADE_MS));
      screen.remove();

      if (splash !== undefined) URL.revokeObjectURL(splash);
      if (ball !== undefined) URL.revokeObjectURL(ball);
    },
  };
}
