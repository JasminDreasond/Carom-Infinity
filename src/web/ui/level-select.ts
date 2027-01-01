/**
 * The universal level picker.
 *
 * Both the story planets and the community level sets open this modal: it
 * reads the profile progress for the round set and only lets the player start
 * a level that is already unlocked.
 *
 * @module web/ui/level-select
 */

import type { Game } from '#api/Game.js';
import { countRings } from '#api/Rings.js';
import { detectImageMime } from '#builders/utils/thumbnail.js';
import { LEVELS } from '#data/Difficulty.js';

import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';
import { cacheMediaBytes, releaseMedia } from '#web/utils/media-cache.js';
import { closeModal } from '#web/utils/modal.js';
import { notify } from '#web/utils/notify.js';
import { levelProgress, roundSetKey, type LevelProgress } from '#web/utils/play.js';
import { spriteUrl } from '#web/utils/sprites.js';

/** Options accepted by {@link showLevelSelect}. */
export interface LevelSelectOptions {
  /** Title shown at the top of the modal. */
  readonly title: string;
  /** Round set the levels belong to. */
  readonly roundSet: string;
  /** Level names, in play order. */
  readonly levels: readonly string[];
  /** Background asset of each level, in play order. */
  readonly backgrounds?: readonly string[];
  /** Embedded thumbnail image of each level, in play order. */
  readonly thumbnails?: readonly (Uint8Array | undefined)[];
  /** Level highlighted when the modal opens, zero based. */
  readonly initialLevel?: number;
  /** Called when the player closes the picker without choosing a level. */
  readonly onBack?: () => void;
  /** Called after the player picks a level. */
  readonly onPlay?: (index: number) => void;
}

/**
 * Event fired when the player starts a level.
 *
 * The gameplay renderer listens for it; the play flow only owns the menus.
 */
export const PLAY_LEVEL_EVENT = 'carom:play-level';

/** Detail of {@link PLAY_LEVEL_EVENT}. */
export interface PlayLevelDetail {
  /** Round set that owns the level. */
  readonly roundSet: string;
  /** Zero-based level index. */
  readonly level: number;
  /** Display name of the level. */
  readonly name: string;
  /** Difficulty id the player picked. */
  readonly difficulty: number;
}

/**
 * Starts a level and lets the rest of the client know.
 *
 * @param game Game the level belongs to.
 * @param options Level to start.
 * @returns The event detail that was dispatched.
 */
export function startLevel(
  game: Game,
  options: {
    readonly roundSet: string;
    readonly level: number;
    readonly name?: string;
    readonly difficulty?: number;
  },
): PlayLevelDetail {
  const detail: PlayLevelDetail = {
    roundSet: options.roundSet,
    level: Math.max(0, Math.trunc(options.level)),
    name: options.name ?? '',
    difficulty: options.difficulty ?? 2,
  };

  logLoad(
    `play: starting ${detail.roundSet} level ${detail.level + 1}${
      detail.name.length > 0 ? ` (${detail.name})` : ''
    } on difficulty ${detail.difficulty}`,
  );
  window.dispatchEvent(new CustomEvent<PlayLevelDetail>(PLAY_LEVEL_EVENT, { detail }));
  notify(
    detail.name.length > 0
      ? t('play.startingLevel', { level: detail.level + 1, name: detail.name })
      : t('play.startingLevelNumber', { level: detail.level + 1 }),
  );

  void game;

  return detail;
}

/**
 * Opens the level picker.
 *
 * @param game Game whose profile holds the progress.
 * @param options Levels to show.
 * @returns The overlay element.
 */
export async function showLevelSelect(
  game: Game,
  options: LevelSelectOptions,
): Promise<HTMLElement> {
  const [profile, rings] = await Promise.all([game.profile(), game.rings()]);
  const progress: LevelProgress = levelProgress(profile, options.roundSet, options.levels.length);
  const progressKey = roundSetKey(options.roundSet);
  const initial = Math.min(
    Math.max(0, options.initialLevel ?? progress.lastSelected),
    Math.max(0, options.levels.length - 1),
  );
  let selected = initial;
  let difficulty = (await game.difficulty()).id;

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const close = document.createElement('button');
  const tabs = document.createElement('div');
  const hint = document.createElement('p');
  const grid = document.createElement('div');
  const footer = document.createElement('footer');
  const footerTitle = document.createElement('p');
  const footerRings = document.createElement('p');
  const footerStatus = document.createElement('p');

  overlay.className = 'play-flow level-select';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'level-select-title');

  panel.className = 'play-flow__panel level-select__panel';
  header.className = 'level-select__header';
  title.className = 'play-flow__title';
  title.id = 'level-select-title';
  title.textContent = options.title;

  close.type = 'button';
  close.className = 'play-flow__link level-select__close';
  close.textContent = t('common.close');

  const thumbnailUrls = new Map<number, string>();
  const thumbnailKeys: string[] = [];

  for (const [index, bytes] of (options.thumbnails ?? []).entries()) {
    if (bytes === undefined || bytes.length === 0) continue;

    const mime = detectImageMime(bytes);

    if (mime === 'application/octet-stream') continue;

    const key = `level-thumbnail:${options.roundSet}:${index}`;

    thumbnailUrls.set(index, cacheMediaBytes(key, bytes, mime));
    thumbnailKeys.push(key);
  }

  let closed = false;
  let thumbnailsReleased = false;
  const releaseThumbnails = (): void => {
    if (thumbnailsReleased) return;
    thumbnailsReleased = true;
    for (const key of thumbnailKeys) releaseMedia(key);
  };
  const closeOverlay = (back = false): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => {
      releaseThumbnails();
      overlay.remove();
      if (back) options.onBack?.();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    closeOverlay(true);
  };

  close.addEventListener('click', () => closeOverlay(true));
  window.addEventListener('keydown', onKeyDown);

  header.append(title, close);

  tabs.className = 'level-select__tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', t('play.difficultyAria'));

  const tabButtons = new Map<number, HTMLButtonElement>();

  const syncTabs = (): void => {
    for (const [id, button] of tabButtons) {
      const active = id === difficulty;

      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    }
  };

  for (const level of LEVELS) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'level-select__tab';
    button.setAttribute('role', 'tab');
    button.textContent = t(`play.difficulty.${level.name.toLowerCase()}`);
    button.addEventListener('click', () => {
      difficulty = level.id;
      syncTabs();
      renderFooter();
    });
    tabButtons.set(level.id, button);
    tabs.append(button);
  }

  hint.className = 'level-select__hint';
  hint.textContent = t('play.selectLevelHint');
  grid.className = 'level-select__grid';
  footer.className = 'level-select__footer';
  footerTitle.className = 'level-select__level';
  footerRings.className = 'level-select__rings';
  footerStatus.className = 'level-select__status';

  const renderFooter = (): void => {
    const name = options.levels[selected] ?? '';
    const state = progress.levels[selected];
    const ringEntry = rings.rounds.find(
      (entry) => entry.index === selected && roundSetKey(entry.roundSet) === progressKey,
    );
    const ringCount = ringEntry === undefined ? 0 : countRings(ringEntry.mask);

    footerTitle.textContent = t('play.levelTitle', { number: selected + 1, name });
    footerRings.textContent = t('play.goldenRings', { count: ringCount });
    footerStatus.textContent =
      state?.completed === true
        ? t('play.levelCompleted')
        : state?.unlocked === true
          ? t('play.levelUnlocked')
          : t('play.levelLocked');
    footerStatus.dataset.state =
      state?.completed === true ? 'completed' : state?.unlocked === true ? 'open' : 'locked';
  };

  const renderGrid = (): void => {
    grid.replaceChildren();

    progress.levels.forEach((state) => {
      const name = options.levels[state.index] ?? '';
      const background = options.backgrounds?.[state.index] ?? '';
      const button = document.createElement('button');
      const thumb = document.createElement('span');
      const number = document.createElement('span');
      const label = document.createElement('span');
      const badge = document.createElement('span');

      button.type = 'button';
      button.className = 'level-select__tile';
      button.dataset.level = String(state.index);
      button.classList.toggle('is-locked', !state.unlocked);
      button.classList.toggle('is-completed', state.completed);
      button.classList.toggle('is-selected', state.index === selected);
      button.disabled = !state.unlocked;
      button.setAttribute(
        'aria-label',
        state.unlocked
          ? t('play.levelAria', { number: state.number, name })
          : t('play.levelLockedAria', { number: state.number, name }),
      );

      thumb.className = 'level-select__thumb';
      const thumbnail = thumbnailUrls.get(state.index);

      if (thumbnail !== undefined) {
        thumb.style.backgroundImage = `url("${thumbnail}")`;
      } else if (background.length > 0) {
        void spriteUrl(game, `${background} Background`).then((url) => {
          if (url !== undefined) thumb.style.backgroundImage = `url("${url}")`;
        });
      }
      number.className = 'level-select__number';
      number.textContent = String(state.number);
      label.className = 'level-select__name';
      label.textContent = name;
      badge.className = 'level-select__badge';
      badge.textContent = !state.unlocked
        ? t('play.locked')
        : state.completed
          ? t('play.completed')
          : '';

      button.append(thumb, number, label, badge);
      button.addEventListener('mouseenter', () => {
        selected = state.index;
        updateSelection();
      });
      button.addEventListener('focus', () => {
        selected = state.index;
        updateSelection();
      });
      button.addEventListener('click', () => {
        if (!state.unlocked) return;

        selected = state.index;
        renderFooter();
        options.onPlay?.(state.index);
        startLevel(game, {
          roundSet: options.roundSet,
          level: state.index,
          name,
          difficulty,
        });
        closeOverlay(false);
      });
      grid.append(button);
    });
  };

  const updateSelection = (): void => {
    for (const tile of grid.querySelectorAll<HTMLButtonElement>('.level-select__tile')) {
      tile.classList.toggle('is-selected', Number(tile.dataset.level) === selected);
    }
    renderFooter();
  };

  footer.append(footerTitle, footerRings, footerStatus);
  panel.append(header, tabs, hint, grid, footer);
  overlay.append(panel);
  document.body.append(overlay);

  renderGrid();
  syncTabs();
  renderFooter();

  const initialTile = grid.querySelector<HTMLButtonElement>(
    `.level-select__tile[data-level="${initial}"]`,
  );

  initialTile?.scrollIntoView?.({ block: 'nearest' });

  return overlay;
}
