/**
 * The planet picker of a story quest.
 *
 * @module web/ui/planet-select
 */

import type { Game } from '#api/Game.js';
import type { Quest } from '#data/Quest.js';
import type { StoryPlanet } from '#api/Story.js';
import { thumbnailFromRound } from '#builders/utils/thumbnail.js';

import { t } from '#web/i18n/index.js';
import { showLevelSelect, startLevel } from '#web/ui/level-select.js';
import { showPlanetStats } from '#web/ui/planet-stats.js';
import { showResumeGameDialog } from '#web/ui/resume-game.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import { notify } from '#web/utils/notify.js';
import { levelProgress, suspendedCheckpoint } from '#web/utils/play.js';
import {
  createAnimatedSpriteElement,
  createSpriteImage,
  findSpriteKey,
  spriteUrl,
} from '#web/utils/sprites.js';

interface EnvironmentVisual {
  readonly label: string;
  readonly brick?: string;
  readonly fallback?: string;
}

/** Navigation callbacks for the planet picker. */
export interface PlanetSelectOptions {
  /** Called when the player closes the picker. */
  readonly onBack?: () => void;
  /** Called when a level is started from the picker. */
  readonly onPlay?: () => void;
}

/**
 * Resolves the icon of one environment from the first brick of its levels.
 *
 * @param game Game whose dump holds the sprites.
 * @param pack Level pack of the planet.
 * @param environment Environment path.
 * @param styles Brick styles, keyed like the dump.
 * @returns The icon and its fallback background.
 */
async function environmentVisual(
  game: Game,
  pack: Awaited<ReturnType<Game['pack']>>,
  environment: string,
  styles: Awaited<ReturnType<Game['brickStyles']>>,
): Promise<EnvironmentVisual> {
  const label = environment.split('/').filter(Boolean).pop() ?? environment;
  const fallback =
    (await findSpriteKey(game, `${environment} Background`)) ??
    (await findSpriteKey(game, environment));

  for (const preferNormal of [true, false]) {
    for (const round of pack.rounds) {
      if (round.background !== environment) continue;

      for (const brick of round.bricks) {
        const key = brick.style;

        if (key.length === 0 || key === '!None' || key.startsWith('Common/')) continue;
        if (preferNormal && brick.type !== 'CBrickNormal') continue;

        const style = styles.get(key);
        const primary = style?.raw['Primary Sequence'];
        const sequence =
          typeof primary === 'string' && primary.length > 0 && primary !== '!None' ? primary : key;

        if ((await findSpriteKey(game, sequence)) !== undefined) {
          return { label, brick: sequence, fallback };
        }
      }
    }
  }

  return { label, fallback };
}

/**
 * Opens the planet picker of a quest.
 *
 * @param game Game whose dump and profile are read.
 * @param quest Quest to browse.
 * @returns The overlay element.
 */
export async function showPlanetSelect(
  game: Game,
  quest: Quest,
  options: PlanetSelectOptions = {},
): Promise<HTMLElement> {
  const existing = document.querySelector<HTMLElement>('.planet-select:not(.is-closing)');

  if (existing !== null) return existing;

  const quests = await game.quests();
  const questKey =
    [...quests.entries()].find(([, candidate]) => candidate === quest)?.[0] ??
    [...quests.entries()].find(([, candidate]) => candidate.key === quest.key)?.[0] ??
    quest.key;
  const [story, profile, levelsets] = await Promise.all([
    game.story(questKey),
    game.profile(),
    game.levelsets(),
  ]);
  const totals = new Map<string, number>();
  const environmentCache = new Map<string, Promise<EnvironmentVisual>>();
  let brickStyles: Promise<Awaited<ReturnType<Game['brickStyles']>>> | undefined;

  for (const entry of story.planets) {
    const cached = levelsets.get(entry.planet.roundSet);

    if (cached !== undefined) totals.set(entry.planet.roundSet, cached.totalRounds);
  }

  const getEnvironmentVisual = (
    roundSet: string,
    environment: string,
  ): Promise<EnvironmentVisual> => {
    const key = `${roundSet}\0${environment}`;
    let pending = environmentCache.get(key);

    if (pending === undefined) {
      brickStyles ??= game.brickStyles();
      pending = Promise.all([game.pack(roundSet), brickStyles]).then(([pack, styles]) =>
        environmentVisual(game, pack, environment, styles),
      );
      environmentCache.set(key, pending);
    }

    return pending;
  };

  let selected = Math.max(
    0,
    story.planets.findIndex((entry) => entry.unlocked && !entry.completed),
  );

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  const strip = document.createElement('div');
  const content = document.createElement('div');
  const details = document.createElement('div');
  const visual = document.createElement('div');
  const footer = document.createElement('footer');
  const spheres = document.createElement('p');
  const spheresLabel = document.createElement('span');
  const score = document.createElement('p');

  overlay.className = 'play-flow planet-select';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'planet-select-title');

  panel.className = 'play-flow__panel planet-select__panel';
  title.className = 'play-flow__title planet-select__title';
  title.id = 'planet-select-title';
  title.textContent = t('play.selectPlanet', { name: quest.name });

  strip.className = 'planet-select__strip';
  content.className = 'planet-select__content';
  details.className = 'planet-select__details';
  visual.className = 'planet-select__visual';
  footer.className = 'planet-select__footer';
  spheres.className = 'planet-select__spheres';
  spheresLabel.className = 'planet-select__spheres-label';
  score.className = 'planet-select__score';

  const cleanups: Array<() => void> = [];
  const ballIcon = await createAnimatedSpriteElement(game, 'Ball/Selectable Player Balls/Ball', {
    className: 'planet-select__ball',
    cleanups,
  });

  spheres.append(...(ballIcon === undefined ? [] : [ballIcon]), spheresLabel);

  const planetButtons = new Map<number, HTMLButtonElement>();
  let renderToken = 0;
  let closed = false;
  const dispose = (): void => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  const closeOverlay = (after?: () => void, back = true): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => {
      dispose();
      overlay.remove();
      if (back) options.onBack?.();
      after?.();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (overlay.hidden) return;
    if (document.querySelector('.resume-game') !== null) return;

    event.preventDefault();
    closeOverlay();
  };

  window.addEventListener('keydown', onKeyDown);

  const renderDetails = async (): Promise<void> => {
    const current = story.planets[selected];
    const token = ++renderToken;

    if (current === undefined) return;

    const { planet } = current;
    const total = totals.get(planet.roundSet) ?? 0;

    if (total === 0) {
      void game
        .pack(planet.roundSet)
        .then((pack) => {
          if ((totals.get(planet.roundSet) ?? 0) === pack.length) return;

          totals.set(planet.roundSet, pack.length);
          if (selected === current.index) void renderDetails();
        })
        .catch(() => undefined);
    }

    const progress = levelProgress(profile, planet.roundSet, total);
    const rings =
      current.totalRings > 0
        ? Math.round((current.rings / current.totalRings) * 100)
        : progress.percent;
    const best = profile.statsFor(planet.roundSet);
    const difficulty = Math.min(5, Math.max(0, planet.difficulty));
    const stars = '★'.repeat(difficulty) + '☆'.repeat(Math.max(0, 5 - difficulty));
    const content = document.createElement('div');

    content.className = 'planet-select__details-inner';

    const heading = document.createElement('h3');
    const difficultyLabel = document.createElement('p');
    const starsLabel = document.createElement('p');
    const collected = document.createElement('p');
    const environmentsLabel = document.createElement('p');
    const environments = document.createElement('div');
    const played = document.createElement('p');
    const actions = document.createElement('div');
    const statsButton = document.createElement('button');

    heading.className = 'planet-select__name';
    heading.textContent = planet.name;
    difficultyLabel.className = 'planet-select__label';
    difficultyLabel.textContent = t('play.difficultyLabel');
    starsLabel.className = 'planet-select__stars';
    starsLabel.textContent = stars;
    starsLabel.setAttribute('aria-label', t('play.difficultyValue', { value: difficulty }));
    collected.className = 'planet-select__collected';
    const ring = await createAnimatedSpriteElement(game, 'Bricks/Common/Coin', {
      className: 'planet-select__ring',
      cleanups,
    });
    const collectedLabel = document.createElement('span');

    collectedLabel.textContent = t('play.collected', { percent: rings });
    collected.append(...(ring === undefined ? [] : [ring]), collectedLabel);
    environmentsLabel.className = 'planet-select__label';
    environmentsLabel.textContent = t('play.environments');
    environments.className = 'planet-select__environments';

    for (const environment of planet.environments) {
      const visual = await getEnvironmentVisual(planet.roundSet, environment);

      if (token !== renderToken) return;

      const item = document.createElement('span');

      item.className = 'planet-select__environment';
      item.title = visual.label;
      item.setAttribute('role', 'img');
      item.setAttribute('aria-label', visual.label);

      if (visual.brick !== undefined) {
        const icon = await createAnimatedSpriteElement(game, visual.brick, {
          className: 'planet-select__environment-icon',
          cleanups,
        });

        if (icon !== undefined) item.append(icon);
      } else if (visual.fallback !== undefined) {
        const icon = await createSpriteImage(game, visual.fallback, {
          className: 'planet-select__environment-icon',
          alt: visual.label,
        });

        if (icon !== undefined) item.append(icon);
      }

      environments.append(item);
    }

    played.className = 'planet-select__played';
    played.textContent = t('play.levelsPlayed', {
      played: progress.completed,
      total: progress.total,
      percent: progress.percent,
    });
    actions.className = 'planet-select__actions';
    statsButton.type = 'button';
    statsButton.className = 'play-flow__link';
    statsButton.textContent = t('play.showPlanetStats');
    statsButton.addEventListener('click', () => {
      void showPlanetStats({
        game,
        planetName: planet.name,
        roundSet: planet.roundSet,
        rings: current.rings,
        totalRings: current.totalRings,
        planetImage: planet.image('large'),
      });
    });

    const canShowStats = current.completed || import.meta.env.DEV;

    if (canShowStats) {
      if (import.meta.env.DEV && !current.completed) {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');

        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        icon.classList.add('planet-select__dev-icon');
        path.setAttribute(
          'd',
          'M8.6 7.4 4 12l4.6 4.6 1.4-1.4L6.8 12l3.2-3.2-1.4-1.4Zm6.8 0-1.4 1.4L17.2 12 14 15.2l1.4 1.4L20 12l-4.6-4.6Z',
        );
        icon.append(path);

        const hint = t('play.planetStatsDevHint');

        statsButton.title = hint;
        statsButton.setAttribute('aria-label', `${t('play.showPlanetStats')} (${hint})`);
        statsButton.append(' ', icon);
      }

      actions.append(statsButton);
    }

    content.append(
      heading,
      difficultyLabel,
      starsLabel,
      collected,
      environmentsLabel,
      environments,
      played,
      ...(canShowStats ? [actions] : []),
    );

    const [large, starfield] = await Promise.all([
      createSpriteImage(
        game,
        planet.image('large').length > 0
          ? planet.image('large')
          : 'Interface/Quest Select/Planets/Unknown Planet',
        { className: 'planet-select__image', alt: planet.name },
      ),
      createSpriteImage(game, 'Interface/Quest Select/Planets/starBackground', {
        className: 'planet-select__starfield',
      }),
    ]);

    if (token !== renderToken) return;

    visual.replaceChildren(
      ...(starfield === undefined ? [] : [starfield]),
      ...(large === undefined ? [] : [large]),
    );
    details.replaceChildren(content);

    spheresLabel.textContent = t('play.ionSpheres', { count: 0 });
    score.textContent = t('play.tournamentScore', { score: best.score });
  };

  const select = (index: number): void => {
    if (index < 0 || index >= story.planets.length) return;
    selected = index;

    for (const [position, button] of planetButtons) {
      const active = position === index;

      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', String(active));
    }

    void renderDetails();
  };

  const openPlanet = async (entry: StoryPlanet): Promise<void> => {
    const { planet } = entry;

    if (!entry.unlocked) {
      logLoad(`play: planet ${planet.name} is locked`);
      notify(t('play.planetLockedAria', { name: planet.name }));

      return;
    }

    const pack = await game.pack(planet.roundSet);
    const levels = pack.rounds.map((round) => round.name);
    const backgrounds = pack.rounds.map((round) => round.background);
    const thumbnails = pack.rounds.map((round) => thumbnailFromRound(round.toJSON()));
    const checkpoint = suspendedCheckpoint(profile, planet.roundSet);
    const openLevels = (): void => {
      overlay.hidden = true;
      void showLevelSelect(game, {
        title: planet.name,
        roundSet: planet.roundSet,
        levels,
        backgrounds,
        thumbnails,
        onBack: () => {
          overlay.hidden = false;
        },
        onPlay: () => {
          window.removeEventListener('keydown', onKeyDown);
          dispose();
          overlay.remove();
          options.onPlay?.();
        },
      });
    };

    if (checkpoint !== undefined && checkpoint.round < levels.length) {
      showResumeGameDialog({
        onResume: () => {
          closeOverlay(() => {
            options.onPlay?.();
            startLevel(game, {
              roundSet: planet.roundSet,
              level: checkpoint.round,
              name: levels[checkpoint.round] ?? '',
              difficulty: profile.difficulty.id,
            });
          }, false);
        },
        onNewGame: openLevels,
      });
      return;
    }

    openLevels();
  };

  story.planets.forEach((entry, index) => {
    const button = document.createElement('button');
    const image = document.createElement('img');
    const lock = document.createElement('span');

    button.type = 'button';
    button.className = 'planet-select__planet';
    button.classList.toggle('is-locked', !entry.unlocked);
    button.classList.toggle('is-completed', entry.completed);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute(
      'aria-label',
      entry.unlocked ? entry.planet.name : t('play.planetLockedAria', { name: entry.planet.name }),
    );
    image.alt = '';
    image.draggable = false;
    lock.className = 'planet-select__lock';
    lock.textContent = !entry.unlocked
      ? t('play.locked')
      : entry.completed
        ? t('play.completed')
        : '';

    void spriteUrl(
      game,
      entry.planet.image('small').length > 0
        ? entry.planet.image('small')
        : 'Interface/Quest Select/Planets/Unknown Planet',
    ).then((url) => {
      if (url !== undefined) image.src = url;
    });

    button.append(image, lock);
    button.addEventListener('mouseenter', () => select(index));
    button.addEventListener('focus', () => select(index));
    button.addEventListener('click', () => {
      select(index);
      void openPlanet(entry);
    });
    planetButtons.set(index, button);
    strip.append(button);
  });

  const closeButton = document.createElement('button');

  closeButton.type = 'button';
  closeButton.className = 'play-flow__link planet-select__close';
  closeButton.textContent = t('common.close');
  closeButton.addEventListener('click', () => closeOverlay());

  content.append(details, visual);
  footer.append(spheres, score, closeButton);
  panel.append(title, strip, content, footer);
  overlay.append(panel);
  document.body.append(overlay);

  select(selected);

  return overlay;
}
