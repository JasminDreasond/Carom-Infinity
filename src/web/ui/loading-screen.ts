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
import { findSpriteKey, releaseSpriteUrl, spriteUrlByKey } from '#web/utils/sprites.js';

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

/** The sprite sheet of the loading ball, already decoded. */
interface BallSprite {
  readonly key: string;
  readonly url: string;
  readonly frames: number;
  readonly width: number;
  readonly height: number;
}

/** Duration of the fade out, matching `_loading.scss`. */
const FADE_MS = 320;

/**
 * Resolution bucket used to tune the vignette in `_loading.scss`.
 *
 * - `base`: the original 4:3 game resolution (800x600, 1024x768), where the
 *   art already fills the window and the vignette is not needed;
 * - `hd`: 720p–1080p monitors;
 * - `qhd`: 2K monitors;
 * - `uhd`: 4K monitors and above.
 */
type ViewportTier = 'base' | 'hd' | 'qhd' | 'uhd';

/** Classifies the current window into a viewport tier. */
function viewportTier(width = window.innerWidth, height = window.innerHeight): ViewportTier {
  if (width <= 1024 && height <= 768 && width / Math.max(1, height) <= 4 / 3 + 0.02) {
    return 'base';
  }

  if (width >= 3840 || height >= 2160) return 'uhd';
  if (width >= 2560 || height >= 1440) return 'qhd';

  return 'hd';
}

/** Reads the frame count and size of a sequence from the sprite metadata. */
async function ballFrames(
  game: Game,
  key: string,
): Promise<{ frames: number; width: number; height: number }> {
  try {
    const document = await game.document('sprites', key);
    const list = document?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
    const frames = Array.isArray(list) ? list : list === undefined ? [] : [list];
    const first = frames[0];

    if (first === undefined) return { frames: 1, width: 21, height: 22 };

    return {
      frames: frames.length,
      width: Number(first.Right ?? 21) - Number(first.Left ?? 0),
      height: Number(first.Bottom ?? 22) - Number(first.Top ?? 0),
    };
  } catch {
    return { frames: 1, width: 21, height: 22 };
  }
}

/** Finds the ball used by the loading screen, with a few fallbacks. */
async function loadBall(game: Game): Promise<BallSprite | undefined> {
  const candidates = [
    await findSpriteKey(game, 'Ball/Selectable Player Balls/Ball'),
    await findSpriteKey(game, 'Ball/Selectable Player Balls/Default'),
  ].filter((key): key is string => key !== undefined);

  if (candidates.length === 0) {
    const keys = await game.keys('sprites');
    const fallback =
      keys.find((key) => /selectable player balls\/ball(\.|$)/i.test(key)) ??
      keys.find((key) => /selectable player balls\//i.test(key));

    if (fallback !== undefined) candidates.push(fallback);
  }

  for (const key of candidates) {
    const url = await spriteUrlByKey(game, key);
    if (url === undefined) continue;

    const { frames, width, height } = await ballFrames(game, key);

    return { key, url, frames, width, height };
  }

  logLoad('loading: no ball sprite found in the dump');

  return undefined;
}

/**
 * Mounts the loading screen over the page.
 *
 * @param game Game whose dump holds the splash art.
 * @returns The handle used to update and dismiss it.
 */
export async function createLoadingScreen(game: Game): Promise<LoadingScreen> {
  const [splashKey, ball] = await Promise.all([
    findSpriteKey(game, 'Splash Screens/Splash'),
    loadBall(game),
  ]);
  const splash = splashKey === undefined ? undefined : await spriteUrlByKey(game, splashKey);

  if (ball === undefined) logLoad('loading: ball sprite is missing');

  const screen = document.createElement('div');
  const background = document.createElement('img');
  const board = document.createElement('div');
  const spinner = document.createElement('div');
  const sheet = document.createElement('img');
  const title = document.createElement('p');
  const bar = document.createElement('div');
  const fill = document.createElement('div');
  const label = document.createElement('p');

  screen.className = 'loading';
  screen.setAttribute('role', 'status');
  screen.setAttribute('aria-live', 'polite');
  screen.setAttribute('aria-busy', 'true');

  const syncViewport = (): void => {
    screen.dataset.viewport = viewportTier();
  };

  syncViewport();
  window.addEventListener('resize', syncViewport);

  background.className = 'loading__splash';
  background.alt = '';
  if (splash !== undefined) background.src = splash;

  board.className = 'loading__board';

  spinner.className = 'loading__ball';
  if (ball !== undefined) {
    const scale = 1.2;

    spinner.style.setProperty('--ball-frames', String(ball.frames));
    spinner.style.setProperty('--ball-width', `${ball.width * scale}px`);
    spinner.style.setProperty('--ball-height', `${ball.height * scale}px`);

    sheet.className = 'loading__ball-sheet';
    sheet.src = ball.url;
    sheet.alt = '';
    sheet.draggable = false;
    spinner.append(sheet);
  } else {
    spinner.hidden = true;
  }

  title.className = 'loading__title';
  title.setAttribute('aria-label', 'Loading...');
  title.append('Loading');

  const dots = document.createElement('span');
  dots.className = 'loading__dots';
  dots.setAttribute('aria-hidden', 'true');

  for (let index = 0; index < 3; index += 1) {
    const dot = document.createElement('span');
    dot.className = 'loading__dot';
    dot.textContent = '.';
    dots.append(dot);
  }

  title.append(dots);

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

      window.removeEventListener('resize', syncViewport);
      screen.classList.remove('loading--visible');
      screen.classList.add('loading--done');
      await new Promise((resolve) => window.setTimeout(resolve, FADE_MS));
      screen.remove();

      if (splashKey !== undefined) releaseSpriteUrl(splashKey);
      if (ball !== undefined) releaseSpriteUrl(ball.key);
    },
  };
}
