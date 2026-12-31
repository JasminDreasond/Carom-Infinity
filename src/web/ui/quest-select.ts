/**
 * The "Select a Quest to play" screen opened by Play Game.
 *
 * The list comes from the dump's `.Quest.txt` files: the two story campaigns
 * open the planet picker and the catalog quest (the one without planets)
 * opens the community level browser.
 *
 * @module web/ui/quest-select
 */

import type { Game } from '#api/Game.js';
import type { Quest } from '#data/Quest.js';

import { t } from '#web/i18n/index.js';
import { showCatalogMenu } from '#web/ui/catalog-menu.js';
import { showPlanetSelect } from '#web/ui/planet-select.js';
import { playerLevel } from '#web/utils/level.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import { spriteUrl } from '#web/utils/sprites.js';

/**
 * Opens the quest picker.
 *
 * @param game Game whose dump and profile are read.
 * @returns The overlay element.
 */
export async function showQuestSelect(game: Game): Promise<HTMLElement> {
  const existing = document.querySelector<HTMLElement>('.quest-select:not(.is-closing)');

  if (existing !== null) return existing;

  const [quests, profile] = await Promise.all([game.quests(), game.profile()]);
  const list = [...quests.values()];
  let selected = list[0];

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const player = document.createElement('h2');
  const rank = document.createElement('p');
  const prompt = document.createElement('p');
  const listElement = document.createElement('div');
  const description = document.createElement('p');
  const close = document.createElement('button');

  overlay.className = 'play-flow quest-select';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'quest-select-player');

  panel.className = 'play-flow__panel quest-select__panel';
  player.className = 'play-flow__title quest-select__player';
  player.id = 'quest-select-player';
  player.textContent = profile.name.trim().length > 0 ? profile.name : t('play.player');
  rank.className = 'quest-select__rank';
  rank.textContent = t('play.rank', {
    rank: playerLevel.state.rank?.name ?? t('play.unknownRank'),
  });
  prompt.className = 'quest-select__prompt';
  prompt.textContent = t('play.selectQuest');
  listElement.className = 'quest-select__list';
  description.className = 'quest-select__description';
  close.type = 'button';
  close.className = 'play-flow__link quest-select__close';
  close.textContent = t('common.close');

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
    if (overlay.hidden) return;

    event.preventDefault();
    closeOverlay();
  };

  close.addEventListener('click', () => closeOverlay());
  window.addEventListener('keydown', onKeyDown);

  const backToQuests = (): void => {
    overlay.hidden = false;
  };
  const childStarted = (): void => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  const openQuest = (quest: Quest): void => {
    logLoad(`play: quest selected ${quest.name}`);
    overlay.hidden = true;

    if (quest.planets.length === 0) {
      void showCatalogMenu(game, { onBack: backToQuests, onPlay: childStarted });
    } else {
      void showPlanetSelect(game, quest, { onBack: backToQuests, onPlay: childStarted });
    }
  };

  const select = (quest: Quest): void => {
    selected = quest;
    description.textContent = quest.description;

    for (const button of listElement.querySelectorAll<HTMLButtonElement>('.quest-select__quest')) {
      button.classList.toggle('is-selected', button.dataset.quest === quest.key);
    }
  };

  for (const [questKey, quest] of quests) {
    const story = await game.story(questKey);
    const completed = story.size > 0 && story.completed.length >= story.size;
    const button = document.createElement('button');
    const icon = document.createElement('span');
    const name = document.createElement('span');
    const check = document.createElement('span');

    button.type = 'button';
    button.className = 'quest-select__quest';
    button.dataset.quest = quest.key;
    button.addEventListener('mouseenter', () => select(quest));
    button.addEventListener('focus', () => select(quest));
    button.addEventListener('click', () => openQuest(quest));

    icon.className = 'quest-select__icon';
    const url = quest.image.length > 0 ? await spriteUrl(game, quest.image) : undefined;

    if (url !== undefined) {
      const image = document.createElement('img');

      image.src = url;
      image.alt = '';
      image.draggable = false;
      icon.append(image);
    }

    name.className = 'quest-select__name';
    name.textContent = quest.name;
    check.className = 'quest-select__check';
    check.textContent = completed ? '✓' : '';
    check.setAttribute('aria-label', completed ? t('play.questCompleted') : '');
    button.append(icon, name, check);
    listElement.append(button);
  }

  panel.append(player, rank, prompt, listElement, description, close);
  overlay.append(panel);
  document.body.append(overlay);

  if (selected !== undefined) select(selected);

  return overlay;
}
