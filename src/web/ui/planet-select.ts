/**
 * The planet picker of a story quest.
 *
 * @module web/ui/planet-select
 */

import type { Game } from '#api/Game.js';
import type { Quest } from '#data/Quest.js';
import type { StoryPlanet } from '#api/Story.js';

import { t } from '#web/i18n/index.js';
import { showLevelSelect, startLevel } from '#web/ui/level-select.js';
import { showResumeGameDialog } from '#web/ui/resume-game.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import { notify } from '#web/utils/notify.js';
import { levelProgress, suspendedCheckpoint } from '#web/utils/play.js';
import { spriteUrl } from '#web/utils/sprites.js';

/**
 * Opens the planet picker of a quest.
 *
 * @param game Game whose dump and profile are read.
 * @param quest Quest to browse.
 * @returns The overlay element.
 */
export async function showPlanetSelect(game: Game, quest: Quest): Promise<HTMLElement> {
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

  for (const entry of story.planets) {
    const cached = levelsets.get(entry.planet.roundSet);

    if (cached !== undefined) totals.set(entry.planet.roundSet, cached.totalRounds);
  }

  let selected = Math.max(
    0,
    story.planets.findIndex((entry) => entry.unlocked && !entry.completed),
  );
  let showStats = false;

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const title = document.createElement('h2');
  const strip = document.createElement('div');
  const content = document.createElement('div');
  const details = document.createElement('div');
  const visual = document.createElement('div');
  const footer = document.createElement('footer');
  const spheres = document.createElement('p');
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
  score.className = 'planet-select__score';

  const planetButtons = new Map<number, HTMLButtonElement>();
  let renderToken = 0;
  let closed = false;
  const closeOverlay = (after?: () => void): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => {
      overlay.remove();
      after?.();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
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
    collected.textContent = t('play.collected', { percent: rings });
    environmentsLabel.className = 'planet-select__label';
    environmentsLabel.textContent = t('play.environments');
    environments.className = 'planet-select__environments';

    for (const environment of planet.environments) {
      const url =
        (await spriteUrl(game, `${environment} Background`)) ??
        (await spriteUrl(game, environment));

      if (token !== renderToken) return;

      const item = document.createElement(url === undefined ? 'span' : 'img');

      item.className = 'planet-select__environment';
      item.title = environment.split('/').filter(Boolean).pop() ?? environment;

      if (url !== undefined && item instanceof HTMLImageElement) {
        item.src = url;
        item.alt = item.title;
        item.draggable = false;
      } else {
        item.textContent = environment.split('/').filter(Boolean).pop() ?? environment;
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
      showStats = !showStats;
      void renderDetails();
    });
    actions.append(statsButton);

    content.append(
      heading,
      difficultyLabel,
      starsLabel,
      collected,
      environmentsLabel,
      environments,
    );

    if (showStats) {
      const stats = document.createElement('div');

      stats.className = 'planet-select__stats';
      stats.textContent = t('play.planetStats', {
        completed: progress.completed,
        total: progress.total,
        score: best.score,
      });
      content.append(stats);
    }

    content.append(played, actions);

    const large = document.createElement('img');
    const largeUrl = await spriteUrl(
      game,
      planet.image('large').length > 0
        ? planet.image('large')
        : 'Interface/Quest Select/Planets/Unknown Planet',
    );

    if (token !== renderToken) return;

    large.className = 'planet-select__image';
    large.alt = planet.name;
    large.draggable = false;
    if (largeUrl !== undefined) large.src = largeUrl;
    visual.replaceChildren(large);
    details.replaceChildren(content);

    spheres.textContent = t('play.ionSpheres', { count: 0 });
    score.textContent = t('play.tournamentScore', { score: best.score });
  };

  const select = (index: number): void => {
    if (index < 0 || index >= story.planets.length) return;
    selected = index;
    showStats = false;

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
    const checkpoint = suspendedCheckpoint(profile, planet.roundSet);
    const openLevels = (): void => {
      closeOverlay(() => {
        void showLevelSelect(game, {
          title: planet.name,
          roundSet: planet.roundSet,
          levels,
          backgrounds,
        });
      });
    };

    if (checkpoint !== undefined && checkpoint.round < levels.length) {
      showResumeGameDialog({
        onResume: () => {
          closeOverlay(() => {
            startLevel(game, {
              roundSet: planet.roundSet,
              level: checkpoint.round,
              name: levels[checkpoint.round] ?? '',
              difficulty: profile.difficulty.id,
            });
          });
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
