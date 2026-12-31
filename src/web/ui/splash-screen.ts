/**
 * The publisher splash shown right after the opening movie.
 *
 * @module web/ui/splash-screen
 */

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';
import { findSpriteKey, releaseSpriteUrl, spriteUrlByKey } from '#web/utils/sprites.js';

/** How long the logo stays fully visible. */
const HOLD_MS = 1500;

/** Duration of the fade in and fade out, matching `_splash.scss`. */
const FADE_MS = 450;

/** Waits for a CSS transition to finish. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Shows the Reflexive logo and fades it out.
 *
 * @param game Game whose dump holds the logo.
 * @param onShow Called once the logo is on the page.
 * @returns Resolves once the splash is gone.
 */
export async function playSplashScreen(game: Game, onShow?: () => void): Promise<void> {
  const key = await findSpriteKey(game, 'Splash Screens/CompanyLogo');
  const url = key === undefined ? undefined : await spriteUrlByKey(game, key);

  if (key === undefined || url === undefined) {
    logLoad('splash: CompanyLogo.png is not in the dump');
    return;
  }

  const splash = document.createElement('div');
  const logo = document.createElement('img');

  splash.className = 'splash';
  logo.className = 'splash__logo';
  logo.alt = t('splash.logoAlt');
  logo.src = url;
  splash.append(logo);
  document.body.append(splash);
  onShow?.();

  await new Promise<void>((resolve) => {
    if (logo.complete) {
      resolve();
      return;
    }

    logo.addEventListener('load', () => resolve(), { once: true });
    logo.addEventListener('error', () => resolve(), { once: true });
  });

  await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
  splash.classList.add('splash--visible');
  await delay(HOLD_MS);
  splash.classList.remove('splash--visible');
  await delay(FADE_MS);
  splash.remove();
  releaseSpriteUrl(key);
  logLoad('splash: finished');
}
