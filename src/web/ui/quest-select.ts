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
import { MAX_PLAYER_NAME } from '#web/ui/player-name.js';
import { playerLevel } from '#web/utils/level.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import { notify } from '#web/utils/notify.js';
import { notifyProfileChanged } from '#web/utils/profile-events.js';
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
  const header = document.createElement('header');
  const player = document.createElement('h2');
  const changePlayer = document.createElement('button');
  const rank = document.createElement('p');
  const prompt = document.createElement('p');
  const listElement = document.createElement('div');
  const description = document.createElement('p');
  const close = document.createElement('button');
  const questRows = new Map<
    string,
    { button: HTMLButtonElement; check: HTMLElement; quest: Quest }
  >();
  const lockedQuests = new Set<string>();

  overlay.className = 'play-flow quest-select';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'quest-select-player');

  panel.className = 'play-flow__panel quest-select__panel';
  header.className = 'quest-select__header';
  player.className = 'play-flow__title quest-select__player';
  player.id = 'quest-select-player';
  changePlayer.type = 'button';
  changePlayer.className = 'play-flow__link quest-select__change';
  changePlayer.textContent = t('play.changePlayer');
  rank.className = 'quest-select__rank';
  prompt.className = 'quest-select__prompt';
  prompt.textContent = t('play.selectQuest');
  listElement.className = 'quest-select__list';
  description.className = 'quest-select__description';
  close.type = 'button';
  close.className = 'play-flow__link quest-select__close';
  close.textContent = t('common.close');

  const refreshPlayerHeader = (): void => {
    player.textContent = profile.name.trim().length > 0 ? profile.name : t('play.player');
    rank.textContent = t('play.rank', {
      rank: playerLevel.state.rank?.name ?? t('play.unknownRank'),
    });
  };

  const refreshQuestStates = async (): Promise<void> => {
    for (const [questKey, entry] of questRows) {
      const story = await game.story(questKey);
      const completed = story.size > 0 && story.completed.length >= story.size;
      const locked = !story.unlocked;

      if (locked) lockedQuests.add(questKey);
      else lockedQuests.delete(questKey);

      entry.button.classList.toggle('is-locked', locked);
      entry.button.disabled = locked;
      entry.button.setAttribute('aria-disabled', String(locked));
      entry.button.setAttribute(
        'aria-label',
        locked ? t('play.questLockedAria', { name: entry.quest.name }) : entry.quest.name,
      );
      entry.check.textContent = locked ? t('play.locked') : completed ? '✓' : '';
      entry.check.setAttribute(
        'aria-label',
        locked
          ? t('play.questLockedAria', { name: entry.quest.name })
          : completed
            ? t('play.questCompleted')
            : '',
      );
    }
  };

  const openNameDialog = (
    title: string,
    initial: string,
    onSave: (name: string) => Promise<void>,
  ): void => {
    const backdrop = document.createElement('div');
    const form = document.createElement('form');
    const heading = document.createElement('h4');
    const label = document.createElement('label');
    const input = document.createElement('input');
    const error = document.createElement('p');
    const actions = document.createElement('div');
    const save = document.createElement('button');
    const cancel = document.createElement('button');

    backdrop.className = 'quest-select__player-name-dialog';
    form.className = 'quest-select__player-name-card';
    heading.textContent = title;
    label.className = 'quest-select__player-name-label';
    label.textContent = t('play.playerNameLabel');
    input.className = 'quest-select__player-name-input';
    input.type = 'text';
    input.maxLength = MAX_PLAYER_NAME;
    input.value = initial;
    input.autocomplete = 'off';
    error.className = 'quest-select__player-name-error';
    error.setAttribute('role', 'alert');
    actions.className = 'quest-select__player-actions';
    save.type = 'submit';
    save.className = 'play-flow__link';
    save.textContent = t('play.save');
    cancel.type = 'button';
    cancel.className = 'play-flow__link';
    cancel.textContent = t('play.cancel');
    cancel.addEventListener('click', () => backdrop.remove());
    actions.append(save, cancel);
    form.append(heading, label, input, error, actions);
    backdrop.append(form);
    backdrop.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        backdrop.remove();
      }
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();

      const value = input.value.trim();

      if (value.length === 0) {
        error.textContent = t('play.playerNameRequired');
        input.focus();
        return;
      }

      void onSave(value)
        .then(() => backdrop.remove())
        .catch((cause: unknown) => {
          error.textContent = cause instanceof Error ? cause.message : t('play.playerSaveFailed');
        });
    });
    overlay.append(backdrop);
    input.focus();
  };

  const openPlayerDialog = (): void => {
    const dialog = document.createElement('div');
    const card = document.createElement('section');
    const title = document.createElement('h3');
    const players = document.createElement('div');
    const status = document.createElement('p');
    const actions = document.createElement('div');
    const select = document.createElement('button');
    const edit = document.createElement('button');
    const remove = document.createElement('button');
    const closeDialog = document.createElement('button');
    let selectedPlayer: number | 'new' =
      profile.playerCount === 0
        ? 'new'
        : Math.min(Math.max(0, profile.currentPlayer), profile.playerCount - 1);

    dialog.className = 'quest-select__players';
    dialog.tabIndex = -1;
    card.className = 'quest-select__players-card';
    title.textContent = t('play.changePlayerTitle');
    players.className = 'quest-select__players-list';
    status.className = 'quest-select__players-status';
    status.setAttribute('role', 'alert');
    actions.className = 'quest-select__player-actions';
    select.type = 'button';
    select.className = 'play-flow__link';
    select.textContent = t('play.select');
    edit.type = 'button';
    edit.className = 'play-flow__link';
    edit.textContent = t('play.edit');
    remove.type = 'button';
    remove.className = 'play-flow__link';
    remove.textContent = t('play.delete');
    closeDialog.type = 'button';
    closeDialog.className = 'play-flow__link';
    closeDialog.textContent = t('common.close');

    const persist = async (): Promise<void> => {
      if (!(await game.save())) throw new Error(t('play.playerSaveFailed'));

      playerLevel.setExperience(profile.experience);
      refreshPlayerHeader();
      await refreshQuestStates();
      notifyProfileChanged();
    };

    const renderPlayers = (): void => {
      players.replaceChildren();

      const addRow = (value: number | 'new', label: string): void => {
        const row = document.createElement('button');

        row.type = 'button';
        row.className = 'quest-select__player-row';
        row.classList.toggle('is-selected', selectedPlayer === value);
        row.textContent = label;
        row.addEventListener('click', () => {
          selectedPlayer = value;
          status.textContent = '';
          renderPlayers();
        });
        row.addEventListener('dblclick', () => {
          selectedPlayer = value;
          select.focus();
          void activate();
        });
        players.append(row);
      };

      addRow('new', t('play.newPlayer'));

      for (const [index, entry] of profile.players.entries()) {
        addRow(index, String(entry.Name ?? '').trim() || t('play.player'));
      }

      edit.disabled = selectedPlayer === 'new';
      remove.disabled = selectedPlayer === 'new';
    };

    const activate = async (): Promise<void> => {
      try {
        if (selectedPlayer === 'new') {
          openNameDialog(t('play.changePlayerTitle'), '', async (name) => {
            profile.createPlayer(name);
            await persist();
            renderPlayers();
            dialog.remove();
          });
          return;
        }

        if (!profile.selectPlayer(selectedPlayer)) return;

        await persist();
        dialog.remove();
      } catch (cause) {
        status.textContent = cause instanceof Error ? cause.message : t('play.playerSaveFailed');
      }
    };

    select.addEventListener('click', () => {
      void activate();
    });
    edit.addEventListener('click', () => {
      if (selectedPlayer === 'new') return;

      const index = selectedPlayer;
      const current = String(profile.players[index]?.Name ?? '');

      openNameDialog(t('play.changePlayerTitle'), current, async (name) => {
        if (!profile.renamePlayer(index, name)) return;
        await persist();
        renderPlayers();
      });
    });
    remove.addEventListener('click', () => {
      if (selectedPlayer === 'new') return;

      const index = selectedPlayer;
      const name = String(profile.players[index]?.Name ?? '').trim() || t('play.player');

      if (!window.confirm(t('play.deletePlayerConfirm', { name }))) return;

      if (!profile.deletePlayer(index)) return;

      void persist()
        .then(() => {
          const count = profile.playerCount;

          selectedPlayer = count === 0 ? 'new' : Math.min(index, count - 1);
          renderPlayers();
        })
        .catch((cause: unknown) => {
          status.textContent = cause instanceof Error ? cause.message : t('play.playerSaveFailed');
        });
    });
    closeDialog.addEventListener('click', () => dialog.remove());
    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dialog.remove();
      }
    });

    actions.append(select, edit, remove, closeDialog);
    card.append(title, players, status, actions);
    dialog.append(card);
    overlay.append(dialog);
    renderPlayers();
    dialog.focus({ preventScroll: true });
  };

  changePlayer.addEventListener('click', openPlayerDialog);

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
  const openQuest = async (quest: Quest, questKey: string): Promise<void> => {
    const story = await game.story(questKey);

    if (!story.unlocked) {
      lockedQuests.add(questKey);
      logLoad(`play: quest ${quest.name} is locked`);
      notify(t('play.questLocked', { name: quest.name, quest: story.requires ?? '' }));
      return;
    }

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

  refreshPlayerHeader();

  for (const [questKey, quest] of quests) {
    const button = document.createElement('button');
    const icon = document.createElement('span');
    const name = document.createElement('span');
    const check = document.createElement('span');

    button.type = 'button';
    button.className = 'quest-select__quest';
    button.dataset.quest = quest.key;
    button.addEventListener('mouseenter', () => select(quest));
    button.addEventListener('focus', () => select(quest));
    button.addEventListener('click', (event) => {
      if (lockedQuests.has(questKey)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void openQuest(quest, questKey);
        return;
      }

      void openQuest(quest, questKey);
    });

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
    questRows.set(questKey, { button, check, quest });
    button.append(icon, name, check);
    listElement.append(button);
  }

  await refreshQuestStates();

  header.append(player, changePlayer);
  panel.append(header, rank, prompt, listElement, description, close);
  overlay.append(panel);
  document.body.append(overlay);

  if (selected !== undefined) select(selected);

  return overlay;
}
