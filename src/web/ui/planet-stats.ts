/**
 * Full-screen planet summary shown by "Show Planet Stats".
 *
 * @module web/ui/planet-stats
 */

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { closeModal } from '#web/utils/modal.js';
import { formatPlayTime } from '#web/utils/play.js';
import { createSpriteImage } from '#web/utils/sprites.js';

/** Data shown by the planet summary. */
export interface PlanetStatsOptions {
  /** Game whose profile holds the counters. */
  readonly game: Game;
  /** Planet display name. */
  readonly planetName: string;
  /** Round set key used to read the profile. */
  readonly roundSet: string;
  /** Rings collected in the planet. */
  readonly rings: number;
  /** Total rings available in the planet. */
  readonly totalRings: number;
  /** Planet image key from the dump. */
  readonly planetImage: string;
}

/**
 * Opens the planet summary screen.
 *
 * @param options Planet and profile data to render.
 * @returns The overlay element.
 */
export async function showPlanetStats(options: PlanetStatsOptions): Promise<HTMLElement> {
  const profile = await options.game.profile();
  const stats = profile.statsFor(options.roundSet);
  const best = profile.careerBest(options.roundSet);
  const totalRings = Math.max(0, options.totalRings);
  const rings = Math.max(0, options.rings);
  const percent = totalRings > 0 ? Math.round((rings / totalRings) * 100) : 0;
  const difficulty = t(`play.difficulty.${profile.difficulty.name.toLowerCase()}`);
  const overlay = document.createElement('div');
  const content = document.createElement('div');
  const title = document.createElement('h2');
  const complete = document.createElement('p');
  const success = document.createElement('p');
  const table = document.createElement('dl');
  const hint = document.createElement('p');

  overlay.className = 'planet-stats';
  overlay.tabIndex = -1;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', t('planetStats.aria'));
  content.className = 'planet-stats__content';
  title.className = 'planet-stats__title';
  title.textContent = t('planetStats.congratulations');
  complete.className = 'planet-stats__complete';
  complete.textContent = t('planetStats.complete', { name: options.planetName });
  success.className = 'planet-stats__success';
  success.textContent = t('planetStats.success', { name: options.planetName });
  table.className = 'planet-stats__table';
  hint.className = 'planet-stats__hint';
  hint.textContent = t('planetStats.continue');

  const rows: Array<[string, string]> = [
    [t('planetStats.name'), profile.name],
    [t('planetStats.rings'), `${rings} / ${totalRings} (${percent}%)`],
    [t('planetStats.bestScore'), String(best.score)],
    [t('planetStats.score'), String(stats.score)],
    [t('planetStats.timePlayed'), formatPlayTime(stats.totalTimePlayed)],
    [t('planetStats.ionSpheres'), '0'],
    [t('planetStats.bricks'), String(stats.bricksDestroyed)],
    [t('planetStats.lostBalls'), String(stats.ballsLost)],
    [t('planetStats.difficulty'), difficulty],
  ];

  for (const [label, value] of rows) {
    const term = document.createElement('dt');
    const description = document.createElement('dd');

    term.textContent = `${label}:`;
    description.textContent = value;
    table.append(term, description);
  }

  content.append(title, complete, success, table, hint);
  overlay.append(content);

  const [logo, planet, background] = await Promise.all([
    createSpriteImage(options.game, 'Interface/Main Menu Logo', {
      className: 'planet-stats__logo',
      alt: 'Ricochet Infinity',
    }),
    createSpriteImage(
      options.game,
      options.planetImage.length > 0
        ? options.planetImage
        : 'Interface/Quest Select/Planets/Unknown Planet',
      { className: 'planet-stats__planet', alt: options.planetName },
    ),
    createSpriteImage(options.game, 'Interface/Quest Select/Planets/starBackground', {
      className: 'planet-stats__background',
    }),
  ]);

  if (background !== undefined) overlay.append(background);
  if (logo !== undefined) overlay.append(logo);
  if (planet !== undefined) overlay.append(planet);

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => overlay.remove());
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };

  overlay.addEventListener('click', close);
  window.addEventListener('keydown', onKeyDown);
  document.body.append(overlay);
  overlay.focus({ preventScroll: true });

  return overlay;
}
