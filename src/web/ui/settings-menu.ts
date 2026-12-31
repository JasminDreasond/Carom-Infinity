/**
 * The Options screen.
 *
 * The dialog is split into the same categories as the original game: sound,
 * controls, the trophy room, help, editor defaults and the credits. Every
 * value that belongs to the player comes from the shared settings store; the
 * read-only tabs read the dump directly.
 *
 * @module web/ui/settings-menu
 */

import type { Game } from '#api/Game.js';
import { formatBytes } from 'tiny-essentials/basics/simpleMath';
import { LEVELS } from '#data/Difficulty.js';

import { menuMusicTracks, playMenuMusic, playMusic, shuffleMenuTracks } from '#web/audio/music.js';
import { playSound } from '#web/audio/sfx.js';
import { dumpKeys } from '#web/i18n/dump.js';
import { LOCALES, onLocaleChange, setLocale, t } from '#web/i18n/index.js';
import {
  GAMEPAD_ACTIONS,
  GAMEPAD_DEVICES,
  GAMEPAD_INPUT_MODES,
  gameInput,
  readControlSchemes,
  type GameInputDevice,
} from '#web/input/gamepad.js';
import { onMenuCaptureChange, setMenuCapture } from '#web/input/menu-navigation.js';
import { isFullscreen, setFullscreen } from '#web/input/shortcuts.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import {
  deleteMod,
  installModFile,
  listMods,
  modsDirectory,
  moveMod,
  openModsDirectory,
  saveModOrder,
  setModEnabled,
  type ModInfo,
} from '#web/utils/mods.js';
import { exitSafeMode, isSafeMode } from '#web/utils/safe-mode.js';
import { settings, type SettingKey } from '#web/utils/settings.js';
import { truncate } from '#web/utils/text.js';
import {
  createAnimatedSprite,
  spriteHotspot,
  spriteSequence,
  spriteUrl,
} from '#web/utils/sprites.js';

/** Every tab of the Options dialog. */
type SettingsTab =
  | 'sound'
  | 'controls'
  | 'gameplay'
  | 'display'
  | 'mainMenu'
  | 'mods'
  | 'editors'
  | 'trophies'
  | 'help'
  | 'credits';

/** The categories shown in the tab bar, in order. */
const TABS: ReadonlyArray<{ id: SettingsTab; labelKey: string }> = [
  { id: 'sound', labelKey: 'settings.tab.sound' },
  { id: 'controls', labelKey: 'settings.tab.controls' },
  { id: 'gameplay', labelKey: 'settings.tab.gameplay' },
  { id: 'display', labelKey: 'settings.tab.display' },
  { id: 'mainMenu', labelKey: 'settings.tab.mainMenu' },
  { id: 'mods', labelKey: 'settings.tab.mods' },
  { id: 'editors', labelKey: 'settings.tab.editors' },
  { id: 'trophies', labelKey: 'settings.tab.trophies' },
  { id: 'help', labelKey: 'settings.tab.help' },
  { id: 'credits', labelKey: 'settings.tab.credits' },
];

/** Settings owned by each tab, so Reset only touches the active one. */
const TAB_SETTINGS: Readonly<Record<SettingsTab, readonly SettingKey[]>> = {
  sound: ['musicEnabled', 'music', 'soundEnabled', 'sound'],
  controls: [
    'controlScheme',
    'gamepadInputMode',
    'gamepadAllowMouse',
    'gamepadDeadZone',
    'gamepadAxisSensitivity',
    'gamepadTimeoutComboKeys',
    'gamepadExpectedId',
    'gamepadIgnoreIds',
    'gamepadMouseShoot',
    'gamepadMousePull',
    'gamepadBindings',
  ],
  gameplay: ['difficulty', 'language', 'showTutorials'],
  display: ['ballTrail'],
  mainMenu: ['menuMusic', 'menuMusicShuffle'],
  mods: [],
  editors: ['showHandles', 'snapToGrid'],
  trophies: [],
  help: [],
  credits: [],
};

/** A row builder shared by the checkbox and range controls. */
interface ToggleControl {
  readonly row: HTMLLabelElement;
  readonly input: HTMLInputElement;
}

/**
 * Builds a checkbox row.
 *
 * @param label Visible label.
 * @param key Setting the checkbox writes.
 * @param hint Optional hint under the label.
 * @returns The row and its input.
 */
function toggle(label: string, key: SettingKey, hint?: string): ToggleControl {
  const row = document.createElement('label');
  const text = document.createElement('span');
  const title = document.createElement('span');
  const input = document.createElement('input');

  row.className = 'settings__row settings__row--toggle';
  text.className = 'settings__text';
  title.className = 'settings__label';
  title.textContent = label;
  text.append(title);

  if (hint !== undefined) {
    const description = document.createElement('span');

    description.className = 'settings__hint';
    description.textContent = hint;
    text.append(description);
  }

  input.type = 'checkbox';
  input.className = 'settings__checkbox';
  input.checked = Boolean(settings.get(key));
  input.addEventListener('change', () => {
    settings.set(key, input.checked);
    logLoad(`settings: ${key} = ${String(input.checked)}`);
  });

  row.append(text, input);

  return { row, input };
}

/** Options of a {@link range} control. */
interface RangeOptions {
  /** Minimum value. */
  min?: number;
  /** Maximum value. */
  max?: number;
  /** Step between values. */
  step?: number;
  /** Formats the value shown next to the label. */
  format?: (value: number) => string;
  /** Called after the value changes. */
  onCommit?: () => void;
}

/**
 * Builds a range row.
 *
 * @param label Visible label.
 * @param key Setting the range writes.
 * @param options Range limits and formatting.
 * @returns The row and its refresh callback.
 */
function range(
  label: string,
  key: SettingKey,
  options: RangeOptions = {},
): { row: HTMLElement; sync: () => void } {
  const row = document.createElement('label');
  const head = document.createElement('span');
  const title = document.createElement('span');
  const value = document.createElement('output');
  const input = document.createElement('input');
  const min = options.min ?? 0;
  const max = options.max ?? 1;
  const format = options.format ?? ((current: number) => `${Math.round(current * 100)}%`);

  row.className = 'settings__row settings__row--range';
  head.className = 'settings__range-head';
  title.className = 'settings__label';
  title.textContent = label;
  value.className = 'settings__value';
  head.append(title, value);

  input.type = 'range';
  input.className = 'settings__range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(options.step ?? 0.01);

  const sync = (): void => {
    const raw = Number(input.value);
    const current = Math.min(max, Math.max(min, Number.isFinite(raw) ? raw : min));

    input.value = String(current);
    value.textContent = format(current);
    settings.set(key, current);
  };

  const refresh = (): void => {
    const current = Number(settings.get(key));
    input.value = String(Number.isFinite(current) ? current : min);
    value.textContent = format(Number(input.value));
  };

  input.addEventListener('input', () => {
    sync();
    options.onCommit?.();
  });
  input.addEventListener('change', () => {
    sync();
    logLoad(`settings: ${key} = ${input.value}`);
    options.onCommit?.();
  });

  row.append(head, input);
  refresh();

  return { row, sync: refresh };
}

/**
 * Builds a text input row.
 *
 * @param label Visible label.
 * @param key Setting the input writes.
 * @param hint Optional hint under the label.
 * @param placeholder Optional placeholder.
 * @returns The row and its input.
 */
function textInput(
  label: string,
  key: SettingKey,
  hint?: string,
  placeholder?: string,
): { row: HTMLLabelElement; input: HTMLInputElement } {
  const row = document.createElement('label');
  const text = document.createElement('span');
  const title = document.createElement('span');
  const input = document.createElement('input');

  row.className = 'settings__row';
  text.className = 'settings__text';
  title.className = 'settings__label';
  title.textContent = label;
  text.append(title);

  if (hint !== undefined) {
    const description = document.createElement('span');

    description.className = 'settings__hint';
    description.textContent = hint;
    text.append(description);
  }

  input.type = 'text';
  input.className = 'settings__input';
  input.value = String(settings.get(key) ?? '');
  if (placeholder !== undefined) input.placeholder = placeholder;
  input.addEventListener('change', () => {
    const value = input.value.trim();

    input.value = value;
    settings.set(key, value);
    logLoad(`settings: ${key} = ${value}`);
  });

  row.append(text, input);

  return { row, input };
}

/**
 * Builds a select row for the fixed option lists of TinyGamepad.
 *
 * @param label Visible label.
 * @param key Setting the select writes.
 * @param options Options to choose from.
 * @param hint Optional hint under the label.
 * @returns The row and its select.
 */
function selectSetting(
  label: string,
  key: SettingKey,
  options: ReadonlyArray<{ value: string; label: string }>,
  hint?: string,
  onChange?: (value: string) => void,
): { row: HTMLLabelElement; select: HTMLSelectElement } {
  const row = document.createElement('label');
  const text = document.createElement('span');
  const title = document.createElement('span');
  const select = document.createElement('select');

  row.className = 'settings__row';
  text.className = 'settings__text';
  title.className = 'settings__label';
  title.textContent = label;
  text.append(title);

  if (hint !== undefined) {
    const description = document.createElement('span');

    description.className = 'settings__hint';
    description.textContent = hint;
    text.append(description);
  }

  select.className = 'settings__select';
  for (const option of options) {
    const element = document.createElement('option');

    element.value = option.value;
    element.textContent = option.label;
    select.append(element);
  }
  select.value = String(settings.get(key) ?? '');
  select.addEventListener('change', () => {
    settings.set(key, select.value);
    logLoad(`settings: ${key} = ${select.value}`);
    onChange?.(select.value);
  });

  row.append(text, select);

  return { row, select };
}

/**
 * Builds the difficulty select.
 *
 * @returns The row and its select.
 */
function difficulty(): { row: HTMLElement; select: HTMLSelectElement } {
  const row = document.createElement('label');
  const title = document.createElement('span');
  const select = document.createElement('select');

  row.className = 'settings__row';
  title.className = 'settings__label';
  title.textContent = t('settings.gameplay.difficulty');
  select.className = 'settings__select';

  for (const level of LEVELS) {
    const option = document.createElement('option');

    option.value = String(level.id);
    option.textContent = t(`difficulty.${level.name.toLowerCase()}`, undefined, level.name);
    select.append(option);
  }

  select.value = String(settings.get('difficulty'));
  select.addEventListener('change', () => {
    settings.set('difficulty', Number(select.value));
    logLoad(`settings: difficulty = ${select.value}`);
  });

  row.append(title, select);

  return { row, select };
}

/**
 * Builds a titled section.
 *
 * @param title Section heading.
 * @returns The section and its body.
 */
function section(title: string): { section: HTMLElement; body: HTMLElement } {
  const wrapper = document.createElement('section');
  const heading = document.createElement('h3');
  const body = document.createElement('div');

  wrapper.className = 'settings__section';
  heading.className = 'settings__section-title';
  heading.textContent = title;
  body.className = 'settings__section-body';
  wrapper.append(heading, body);

  return { section: wrapper, body };
}

/**
 * Scrolls the dialog just enough to keep a search field in view while the
 * results below it shrink or grow.
 *
 * @param container Scrollable dialog body.
 * @param element Element that must stay visible.
 * @returns Nothing.
 */
function keepInView(container: HTMLElement, element: HTMLElement): void {
  const box = container.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const margin = 12;

  if (rect.top < box.top + margin) {
    container.scrollTop -= box.top + margin - rect.top;
  } else if (rect.bottom > box.bottom - margin) {
    container.scrollTop += rect.bottom - box.bottom + margin;
  }
}

/**
 * Opens the Options dialog over the menu.
 *
 * @param game Game the menu belongs to.
 * @param initialTab Tab to open on.
 * @returns The overlay element.
 */
export async function showSettingsMenu(
  game: Game,
  initialTab: SettingsTab = 'sound',
): Promise<HTMLElement> {
  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const subtitle = document.createElement('p');
  const tabs = document.createElement('nav');
  const body = document.createElement('div');
  const footer = document.createElement('footer');
  const status = document.createElement('p');
  const actions = document.createElement('div');
  const reset = document.createElement('button');
  const back = document.createElement('button');

  let activeTab: SettingsTab = initialTab;
  let renderId = 0;
  let testTimer: number | undefined;
  let cleanupTab: (() => void) | undefined;
  let modsChanged = false;
  let modsNotice: HTMLElement | undefined;

  const tabButtons = new Map<SettingsTab, HTMLButtonElement>();

  const setStatus = (message: string): void => {
    status.textContent = message;
  };

  const playTestSound = (): void => {
    if (testTimer !== undefined) window.clearTimeout(testTimer);

    testTimer = window.setTimeout(() => {
      testTimer = undefined;
      void playSound(game, 'Sounds/UI/Button Switch').catch((error: unknown) => {
        logLoad('settings: could not play test sound', error);
      });
    }, 100);
  };

  const soundTab = (): HTMLElement => {
    const fragment = document.createDocumentFragment();
    const audio = section(t('settings.sound.section'));
    const musicToggle = toggle(
      t('settings.sound.music'),
      'musicEnabled',
      t('settings.sound.musicHint'),
    );
    const musicRange = range(t('settings.sound.musicVolume'), 'music');
    const soundToggle = toggle(
      t('settings.sound.effects'),
      'soundEnabled',
      t('settings.sound.effectsHint'),
    );

    soundToggle.input.addEventListener('change', () => {
      if (soundToggle.input.checked) playTestSound();
    });

    const soundRange = range(t('settings.sound.effectsVolume'), 'sound', {
      onCommit: playTestSound,
    });
    audio.body.append(musicToggle.row, musicRange.row, soundToggle.row, soundRange.row);
    fragment.append(audio.section);
    return fragment as unknown as HTMLElement;
  };

  const mainMenuTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const menu = section(t('settings.mainMenu.music'));
    const theme = selectSetting(
      t('settings.mainMenu.theme'),
      'menuMusic',
      menuMusicTracks(game),
      t('settings.mainMenu.musicHint'),
      (value) => {
        void playMusic(game, value);
      },
    );
    const shuffle = toggle(
      t('settings.mainMenu.shuffle'),
      'menuMusicShuffle',
      t('settings.mainMenu.shuffleHint'),
    );
    const syncShuffle = (): void => {
      theme.select.disabled = shuffle.input.checked;
    };

    shuffle.input.addEventListener('change', () => {
      syncShuffle();
      if (shuffle.input.checked) void playMenuMusic(game);
    });
    syncShuffle();
    menu.body.append(theme.row, shuffle.row);

    const tracks = menuMusicTracks(game);
    const selected = new Set(shuffleMenuTracks(game));
    const filter = section(t('settings.mainMenu.playlist'));
    const filterHint = document.createElement('p');
    const filterSearch = document.createElement('input');
    const filterActions = document.createElement('div');
    const selectAll = document.createElement('button');
    const deselectAll = document.createElement('button');
    const filterList = document.createElement('div');

    filterHint.className = 'settings__hint';
    filterHint.textContent = t('settings.mainMenu.playlistHint');
    filterSearch.type = 'search';
    filterSearch.className = 'settings__search';
    filterSearch.placeholder = t('settings.mainMenu.search');
    filterSearch.setAttribute('aria-label', t('settings.mainMenu.searchAria'));
    filterList.className = 'settings__mods-list';
    filterActions.className = 'settings__mods-actions';
    selectAll.type = 'button';
    selectAll.className = 'settings__button settings__button--ghost';
    selectAll.textContent = t('common.selectAll');
    deselectAll.type = 'button';
    deselectAll.className = 'settings__button settings__button--ghost';
    deselectAll.textContent = t('common.deselectAll');
    filterActions.append(selectAll, deselectAll);
    filter.body.append(filterHint, filterSearch, filterActions, filterList);

    const saveShuffleTracks = (): void => {
      settings.set(
        'menuMusicShuffleTracks',
        JSON.stringify(
          tracks.filter((track) => selected.has(track.value)).map((track) => track.value),
        ),
      );
      setStatus(t('settings.mainMenu.updated'));
    };

    const visibleTracks = (): typeof tracks => {
      const query = filterSearch.value.trim().toLowerCase();

      if (query.length === 0) return tracks;

      return tracks.filter(
        (track) =>
          track.label.toLowerCase().includes(query) || track.value.toLowerCase().includes(query),
      );
    };

    const renderTracks = (): void => {
      const visible = visibleTracks();

      filterList.replaceChildren();

      if (visible.length === 0) {
        const empty = document.createElement('p');

        empty.className = 'settings__hint';
        empty.textContent = t('settings.mainMenu.noTracks');
        filterList.append(empty);
        keepInView(body, filterSearch);
        return;
      }

      for (const track of visible) {
        const row = document.createElement('label');
        const text = document.createElement('span');
        const title = document.createElement('span');
        const input = document.createElement('input');

        row.className = 'settings__row settings__row--toggle';
        text.className = 'settings__text';
        title.className = 'settings__label';
        title.textContent = track.label;
        text.append(title);
        input.type = 'checkbox';
        input.className = 'settings__checkbox';
        input.checked = selected.has(track.value);
        input.addEventListener('change', () => {
          if (input.checked) selected.add(track.value);
          else selected.delete(track.value);

          saveShuffleTracks();
        });
        row.append(text, input);
        filterList.append(row);
      }

      keepInView(body, filterSearch);
    };

    selectAll.addEventListener('click', () => {
      for (const track of visibleTracks()) selected.add(track.value);
      renderTracks();
      saveShuffleTracks();
    });
    deselectAll.addEventListener('click', () => {
      for (const track of visibleTracks()) selected.delete(track.value);
      renderTracks();
      saveShuffleTracks();
    });
    filterSearch.addEventListener('input', renderTracks);
    renderTracks();

    fragment.append(menu.section, filter.section);
    return fragment as unknown as HTMLElement;
  };

  const modsTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const wrapper = section(t('settings.mods.section'));
    const directory = await modsDirectory();
    const safe = isSafeMode();
    const info = document.createElement('p');
    const notice = document.createElement('p');
    const list = document.createElement('div');

    info.className = 'settings__hint';
    info.textContent = t('settings.mods.info', { directory });
    notice.className = 'settings__mods-notice';
    notice.hidden = !modsChanged;
    notice.textContent = t('settings.mods.changed');
    modsNotice = notice;
    syncModsChanged();
    wrapper.body.append(info);

    if (safe) {
      const safeNotice = document.createElement('div');
      const text = document.createElement('p');
      const leave = document.createElement('button');

      safeNotice.className = 'settings__mods-notice';
      text.textContent = t('settings.mods.safe');
      leave.type = 'button';
      leave.className = 'settings__button settings__button--ghost';
      leave.textContent = t('settings.mods.exitSafe');
      leave.addEventListener('click', () => exitSafeMode());
      safeNotice.append(text, leave);
      wrapper.body.append(safeNotice);
    }

    wrapper.body.append(notice);

    if (isTauri()) {
      const openFolder = document.createElement('button');
      const row = document.createElement('div');

      row.className = 'settings__row';
      openFolder.type = 'button';
      openFolder.className = 'settings__button settings__button--ghost';
      openFolder.textContent = t('settings.mods.openFolder');
      openFolder.addEventListener('click', () => {
        void openModsDirectory().catch((error: unknown) => {
          setStatus(error instanceof Error ? error.message : String(error));
        });
      });
      row.append(openFolder);
      wrapper.body.append(row);
    }

    const upload = document.createElement('label');
    const uploadText = document.createElement('span');
    const input = document.createElement('input');

    upload.className = 'settings__row settings__row--toggle';
    uploadText.className = 'settings__label';
    uploadText.textContent = t('settings.mods.upload');
    input.type = 'file';
    input.accept = '.red,application/zip';
    input.multiple = true;
    input.className = 'settings__mods-upload';
    upload.append(uploadText, input);
    wrapper.body.append(upload);

    const orderHint = document.createElement('p');
    const modsSearch = document.createElement('input');
    const reorderHint = document.createElement('p');
    const modsActions = document.createElement('div');
    const selectAllMods = document.createElement('button');
    const deselectAllMods = document.createElement('button');
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const tbody = document.createElement('tbody');

    orderHint.className = 'settings__hint';
    orderHint.textContent = t('settings.mods.orderHint');
    list.className = 'settings__mods-list';
    table.className = 'settings__mods-table';
    for (const label of [
      '',
      t('settings.mods.table.mod'),
      t('settings.mods.table.order'),
      t('settings.mods.table.enabled'),
      t('settings.mods.table.actions'),
    ]) {
      const cell = document.createElement('th');

      cell.scope = 'col';
      cell.textContent = label;
      headRow.append(cell);
    }
    thead.append(headRow);
    table.append(thead, tbody);
    list.append(table);
    modsSearch.type = 'search';
    modsSearch.className = 'settings__search';
    modsSearch.placeholder = t('settings.mods.search');
    modsSearch.setAttribute('aria-label', t('settings.mods.searchAria'));
    reorderHint.className = 'settings__mods-reorder-hint';
    reorderHint.hidden = true;
    reorderHint.textContent = t('settings.mods.reorderHint');
    modsActions.className = 'settings__mods-actions';
    selectAllMods.type = 'button';
    selectAllMods.className = 'settings__button settings__button--ghost';
    selectAllMods.textContent = t('common.selectAll');
    deselectAllMods.type = 'button';
    deselectAllMods.className = 'settings__button settings__button--ghost';
    deselectAllMods.textContent = t('common.deselectAll');
    modsActions.append(selectAllMods, deselectAllMods);
    wrapper.body.append(orderHint, modsSearch, reorderHint, modsActions, list);

    let setAllMods = async (_enabled: boolean): Promise<void> => {};

    selectAllMods.addEventListener('click', () => void setAllMods(true));
    deselectAllMods.addEventListener('click', () => void setAllMods(false));

    const refresh = async (): Promise<void> => {
      const scroll = body.scrollTop;
      let allMods: ModInfo[] = [];
      let mods: ModInfo[] = [];
      const query = modsSearch.value.trim().toLowerCase();
      const searching = query.length > 0;

      setAllMods = async (enabled: boolean): Promise<void> => {
        for (const mod of mods) {
          if (mod.enabled !== enabled) setModEnabled(mod.file, enabled);
        }

        modsChanged = true;
        await refresh();
      };

      try {
        allMods = await listMods();
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      }

      mods = searching
        ? allMods.filter(
            (mod) =>
              mod.name.toLowerCase().includes(query) || mod.file.toLowerCase().includes(query),
          )
        : allMods;
      syncModsChanged();
      list.classList.toggle('is-searching', searching);
      reorderHint.hidden = !searching;

      if (mods.length === 0) {
        const emptyRow = document.createElement('tr');
        const empty = document.createElement('td');

        empty.className = 'settings__hint';
        empty.colSpan = 5;
        empty.textContent =
          allMods.length === 0 ? t('settings.mods.empty') : t('settings.mods.noMatch');
        emptyRow.append(empty);
        tbody.replaceChildren(emptyRow);
        body.scrollTop = scroll;
        keepInView(body, modsSearch);

        return;
      }

      const rows = mods.map((mod, index) => {
        const row = document.createElement('tr');
        const handleCell = document.createElement('td');
        const handle = document.createElement('span');
        const copy = document.createElement('td');
        const name = document.createElement('span');
        const meta = document.createElement('span');
        const size = document.createElement('span');
        const orderCell = document.createElement('td');
        const controls = document.createElement('div');
        const up = document.createElement('button');
        const down = document.createElement('button');
        const toggleCell = document.createElement('td');
        const toggleLabel = document.createElement('label');
        const toggleText = document.createElement('span');
        const enabled = document.createElement('input');
        const actionCell = document.createElement('td');
        const remove = document.createElement('button');

        row.className = 'settings__mods-row';
        row.draggable = false;
        row.dataset.modFile = mod.file;
        row.title = searching ? t('settings.mods.dragSearch') : t('settings.mods.drag');
        if (!searching) {
          row.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;

            const target = event.target as HTMLElement | null;

            if (target?.closest('button, input, label, a, select, textarea')) return;

            event.preventDefault();

            const startOrder = [
              ...tbody.querySelectorAll<HTMLTableRowElement>('tr[data-mod-file]'),
            ].map((item) => item.dataset.modFile ?? '');
            let moved = false;

            row.classList.add('is-dragging');

            const onMove = (moveEvent: PointerEvent): void => {
              const element = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
              const over = element?.closest<HTMLTableRowElement>('tr.settings__mods-row');

              if (
                over === null ||
                over === undefined ||
                over === row ||
                over.parentElement !== tbody
              ) {
                return;
              }

              const rect = over.getBoundingClientRect();
              const after = moveEvent.clientY > rect.top + rect.height / 2;

              if (after) over.after(row);
              else over.before(row);
              moved = true;
            };

            const finish = (): void => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', finish);
              window.removeEventListener('pointercancel', finish);
              row.classList.remove('is-dragging');

              const order = [
                ...tbody.querySelectorAll<HTMLTableRowElement>('tr[data-mod-file]'),
              ].map((item) => item.dataset.modFile ?? '');

              if (moved && order.some((file, index) => file !== startOrder[index])) {
                saveModOrder(order);
                modsChanged = true;
                void refresh();
              }
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', finish);
            window.addEventListener('pointercancel', finish);
          });
        }
        handle.className = 'settings__mods-handle';
        handle.textContent = '☰';
        handle.title = t('settings.mods.drag');
        handle.setAttribute('aria-hidden', 'true');
        handleCell.append(handle);
        copy.className = 'settings__mods-name';
        name.className = 'settings__label';
        name.textContent = truncate(mod.name, 80, { wholeWords: true });
        name.title = mod.name;
        const formattedSize = formatBytes(mod.size, 1);
        const sizeLabel = `${formattedSize.value} ${formattedSize.unit}`;

        meta.className = 'settings__hint';
        meta.textContent = truncate(mod.file, 80, { wholeWords: true });
        meta.title = mod.file;
        size.className = 'settings__hint settings__mods-size';
        size.textContent = sizeLabel;
        copy.append(name, meta, size);
        controls.className = 'settings__mods-controls';
        up.type = 'button';
        up.className = 'settings__button settings__button--ghost';
        up.textContent = '↑';
        up.title = t('common.moveUp');
        up.setAttribute('aria-label', t('settings.mods.moveUpAria', { name: mod.name }));
        up.disabled = searching || index === 0;
        up.addEventListener('click', () => {
          void (async () => {
            await moveMod(mod.file, -1);
            modsChanged = true;
            await refresh();
          })();
        });
        down.type = 'button';
        down.className = 'settings__button settings__button--ghost';
        down.textContent = '↓';
        down.title = t('common.moveDown');
        down.setAttribute('aria-label', t('settings.mods.moveDownAria', { name: mod.name }));
        down.disabled = searching || index === mods.length - 1;
        down.addEventListener('click', () => {
          void (async () => {
            await moveMod(mod.file, 1);
            modsChanged = true;
            await refresh();
          })();
        });
        controls.append(up, down);
        orderCell.append(controls);
        toggleLabel.className = 'settings__mods-toggle';
        toggleText.textContent = mod.enabled ? t('common.enabled') : t('common.disabled');
        enabled.type = 'checkbox';
        enabled.className = 'settings__checkbox';
        enabled.checked = mod.enabled;
        enabled.addEventListener('change', () => {
          setModEnabled(mod.file, enabled.checked);
          toggleText.textContent = enabled.checked ? t('common.enabled') : t('common.disabled');
          modsChanged = true;
          syncModsChanged();
        });
        toggleLabel.append(toggleText, enabled);
        toggleCell.append(toggleLabel);
        remove.type = 'button';
        remove.className = 'settings__button settings__button--ghost';
        remove.textContent = t('settings.mods.delete');
        remove.addEventListener('click', () => {
          void (async () => {
            await deleteMod(mod.file);
            modsChanged = true;
            await refresh();
          })();
        });
        actionCell.append(remove);
        row.append(handleCell, copy, orderCell, toggleCell, actionCell);
        return row;
      });

      tbody.replaceChildren(...rows);
      body.scrollTop = scroll;
      keepInView(body, modsSearch);
    };

    modsSearch.addEventListener('input', () => {
      void refresh();
    });

    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];

      if (files.length === 0) return;

      void (async () => {
        for (const file of files) {
          try {
            await installModFile(file);
            modsChanged = true;
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error));
            logLoad(`settings: could not install ${file.name}`, error);
          }
        }

        input.value = '';
        await refresh();
      })();
    });

    await refresh();
    cleanupTab = () => {
      modsNotice = undefined;
    };
    fragment.append(wrapper.section);
    return fragment as unknown as HTMLElement;
  };

  const controlsTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const schemes = await readControlSchemes(game);
    const schemeSection = section(t('settings.controls.scheme'));
    const active = gameInput.scheme?.key ?? settings.get('controlScheme');

    if (schemes.length === 0) {
      const empty = document.createElement('p');

      empty.className = 'settings__hint';
      empty.textContent = t('settings.controls.noSchemes');
      schemeSection.body.append(empty);
    }

    for (const scheme of schemes) {
      const row = document.createElement('label');
      const text = document.createElement('span');
      const name = document.createElement('span');
      const hint = document.createElement('span');
      const input = document.createElement('input');
      const description = t(dumpKeys.controlScheme(scheme.key), undefined, scheme.description);

      row.className = 'settings__row settings__row--toggle settings__control-option';
      text.className = 'settings__text';
      name.className = 'settings__label';
      name.textContent = truncate(description || scheme.key, 48, { wholeWords: true });
      name.title = description || scheme.key;
      hint.className = 'settings__hint';
      hint.textContent =
        scheme.controls.length > 0
          ? scheme.controls.map((control) => control.label).join(' • ')
          : scheme.key;
      text.append(name, hint);

      input.type = 'radio';
      input.name = 'control-scheme';
      input.className = 'settings__checkbox';
      input.value = scheme.key;
      input.checked = (active || schemes[0]?.key) === scheme.key;
      input.addEventListener('change', () => {
        if (!input.checked) return;
        settings.set('controlScheme', scheme.key);
        void gameInput.setScheme(scheme.key);
        setStatus(t('settings.controls.schemeSelected', { name: description || scheme.key }));
        logLoad(`settings: controlScheme = ${scheme.key}`);
      });

      row.append(text, input);
      schemeSection.body.append(row);
    }

    const deviceSection = section(t('settings.controls.device'));
    const inputMode = selectSetting(
      t('settings.controls.inputMode'),
      'gamepadInputMode',
      GAMEPAD_INPUT_MODES.map((mode) => ({
        value: mode,
        label:
          mode === 'both'
            ? t('settings.controls.modeBoth')
            : mode === 'keyboard-only'
              ? t('settings.controls.modeKeyboard')
              : t('settings.controls.modeGamepad'),
      })),
      t('settings.controls.inputModeHint'),
    );
    const mouse = toggle(
      t('settings.controls.mouse'),
      'gamepadAllowMouse',
      t('settings.controls.mouseHint'),
    );
    const deadZone = range(t('settings.controls.deadZone'), 'gamepadDeadZone', {
      min: 0,
      max: 0.5,
      step: 0.01,
      format: (value) => value.toFixed(2),
    });
    const sensitivity = range(t('settings.controls.sensitivity'), 'gamepadAxisSensitivity', {
      min: 0,
      max: 1,
      step: 0.05,
      format: (value) => value.toFixed(2),
    });
    const comboTimeout = range(t('settings.controls.comboTimeout'), 'gamepadTimeoutComboKeys', {
      min: 0,
      max: 2000,
      step: 50,
      format: (value) => `${Math.round(value)} ms`,
    });
    const expectedId = textInput(
      t('settings.controls.expectedId'),
      'gamepadExpectedId',
      t('settings.controls.expectedIdHint'),
      t('settings.controls.expectedIdPlaceholder'),
    );
    const ignoreIds = textInput(
      t('settings.controls.ignoreIds'),
      'gamepadIgnoreIds',
      t('settings.controls.ignoreIdsHint'),
      t('settings.controls.ignoreIdsPlaceholder'),
    );
    deviceSection.body.append(
      inputMode.row,
      mouse.row,
      deadZone.row,
      sensitivity.row,
      comboTimeout.row,
      expectedId.row,
      ignoreIds.row,
    );

    const bindingsSection = section(t('settings.controls.bindings'));
    const bindingsHint = document.createElement('p');
    const bindingsList = document.createElement('div');
    const bindingsReset = document.createElement('button');
    const bindingCleanups: Array<() => void> = [];
    const deviceLabels: Record<GameInputDevice, string> = {
      keyboard: t('settings.controls.keyboard'),
      gamepad: t('settings.controls.gamepad'),
      mouse: t('settings.controls.mouseDevice'),
    };

    bindingsHint.className = 'settings__hint';
    bindingsHint.textContent = t('settings.controls.bindingsHint');
    bindingsList.className = 'settings__bindings';
    bindingsReset.type = 'button';
    bindingsReset.className = 'settings__button settings__button--ghost settings__button--small';
    bindingsReset.textContent = t('settings.controls.resetBindings');
    bindingsReset.addEventListener('click', () => {
      gameInput.resetBindings();
      setStatus(t('settings.controls.bindingsReset'));
    });

    const renderBindings = (): void => {
      for (const cleanup of bindingCleanups.splice(0)) cleanup();
      bindingsList.replaceChildren();

      const bindings = gameInput.actionBindings;
      const actions = [...new Set([...GAMEPAD_ACTIONS, ...Object.keys(bindings)])];

      for (const action of actions) {
        const row = document.createElement('div');
        const name = document.createElement('span');
        const devices = document.createElement('div');

        row.className = 'settings__binding-row';
        name.className = 'settings__label';
        name.textContent = action;
        devices.className = 'settings__binding-devices';

        for (const device of GAMEPAD_DEVICES) {
          const cell = document.createElement('div');
          const values = document.createElement('div');
          const add = document.createElement('button');
          const inputs = bindings[action]?.[device] ?? [];

          cell.className = 'settings__binding-device';
          values.className = 'settings__binding-values';
          add.type = 'button';
          add.className = 'settings__bind-button';
          add.textContent = t('settings.controls.bind', { device: deviceLabels[device] });
          add.title = t('settings.controls.bindTitle', {
            device: deviceLabels[device],
            action,
          });
          add.addEventListener('click', () => {
            const label = add.textContent;

            add.blur();
            add.disabled = true;
            add.textContent = t('settings.controls.pressInput');
            void gameInput.captureBinding(device).then((input) => {
              add.disabled = false;
              add.textContent = label;

              if (input === undefined) return;
              gameInput.addBinding(action, device, input);
              setStatus(`${action} (${device}) = ${input}`);
            });
          });

          if (inputs.length === 0) {
            const empty = document.createElement('span');

            empty.className = 'settings__hint';
            empty.textContent = '—';
            values.append(empty);
          }

          for (const input of inputs) {
            const chip = document.createElement('button');
            const remove = document.createElement('span');

            chip.type = 'button';
            chip.className = 'settings__binding-chip';
            chip.title = t('settings.controls.removeInput', { input });
            chip.append(input);
            remove.textContent = '×';
            remove.className = 'settings__binding-remove';
            chip.append(remove);
            chip.addEventListener('click', () => {
              gameInput.removeBinding(action, device, input);
            });
            values.append(chip);
          }

          cell.append(values, add);
          devices.append(cell);
        }

        row.append(name, devices);
        bindingsList.append(row);
      }
    };

    const eventSection = section(t('settings.controls.test'));
    const eventHint = document.createElement('p');
    const gamepadStatus = document.createElement('p');
    const actionGrid = document.createElement('div');
    const actionButtons = new Map<string, HTMLElement>();
    const eventLog = document.createElement('ol');
    const pointerReadout = document.createElement('p');
    const eventCleanups: Array<() => void> = [];

    eventSection.section.classList.add('settings__test-controls');
    eventSection.section.tabIndex = 0;
    eventSection.section.setAttribute('role', 'button');
    eventSection.section.setAttribute('aria-label', t('settings.controls.testAria'));
    eventHint.className = 'settings__hint';
    eventHint.textContent = t('settings.controls.testHint');
    eventSection.section.addEventListener('click', () => {
      setMenuCapture(true);
    });
    const offCapture = onMenuCaptureChange((active) => {
      eventSection.section.classList.toggle('is-capturing', active);
      eventHint.textContent = active
        ? t('settings.controls.testActive')
        : t('settings.controls.testHint');
    });
    const exitCapture = document.createElement('button');

    exitCapture.type = 'button';
    exitCapture.className = 'settings__button settings__button--ghost settings__button--small';
    exitCapture.textContent = t('settings.controls.exitTest');
    exitCapture.addEventListener('click', (event) => {
      event.stopPropagation();
      setMenuCapture(false);
    });
    gamepadStatus.className = 'settings__hint';
    actionGrid.className = 'settings__input-actions';
    eventLog.className = 'settings__event-log';
    pointerReadout.className = 'settings__pointer';

    const ensureAction = (action: string): HTMLElement => {
      const existing = actionButtons.get(action);

      if (existing !== undefined) return existing;

      const button = document.createElement('span');

      button.className = 'settings__action';
      button.textContent = action;
      actionGrid.append(button);
      actionButtons.set(action, button);

      return button;
    };

    const setActionActive = (action: string, active: boolean): void => {
      ensureAction(action).classList.toggle('is-active', active);
    };

    const appendEvent = (message: string): void => {
      const entry = document.createElement('li');

      entry.textContent = message;
      eventLog.prepend(entry);
      while (eventLog.children.length > 6) eventLog.lastElementChild?.remove();
    };

    const updateGamepadStatus = (): void => {
      const pads =
        typeof navigator.getGamepads === 'function'
          ? [...navigator.getGamepads()].filter((pad): pad is Gamepad => pad !== null)
          : [];

      gamepadStatus.textContent =
        pads.length === 0
          ? t('settings.controls.gamepadNone')
          : t('settings.controls.gamepadFound', {
              devices: pads.map((pad) => pad.id).join(' • '),
            });
    };

    updateGamepadStatus();
    window.addEventListener('gamepadconnected', updateGamepadStatus);
    window.addEventListener('gamepaddisconnected', updateGamepadStatus);
    eventCleanups.push(() => {
      window.removeEventListener('gamepadconnected', updateGamepadStatus);
      window.removeEventListener('gamepaddisconnected', updateGamepadStatus);
    });

    const actionNames = [
      ...new Set([
        ...Object.keys(gameInput.bindings),
        'shoot',
        'rotate',
        'pull',
        'move',
        'pointer',
      ]),
    ];
    for (const action of actionNames) ensureAction(action);

    eventCleanups.push(
      gameInput.onAction(({ action, phase }) => {
        setActionActive(action, phase === 'start');
        if (action === 'pointer') return;

        const message = t(
          phase === 'start' ? 'settings.controls.pressed' : 'settings.controls.released',
          { action },
        );

        pointerReadout.textContent = message;
        appendEvent(message);
      }),
    );

    let pointerTimer: number | undefined;
    let lastPointerLog = 0;

    eventCleanups.push(
      gameInput.onPointerMove(({ x, y }) => {
        const now = performance.now();

        setActionActive('pointer', true);
        pointerReadout.textContent = t('settings.controls.pointer', {
          x: Math.round(x),
          y: Math.round(y),
        });

        if (pointerTimer !== undefined) window.clearTimeout(pointerTimer);
        pointerTimer = window.setTimeout(() => {
          setActionActive('pointer', false);
          pointerTimer = undefined;
        }, 160);

        if (now - lastPointerLog > 250) {
          lastPointerLog = now;
          appendEvent(t('settings.controls.pointer', { x: Math.round(x), y: Math.round(y) }));
        }
      }),
    );

    renderBindings();
    const unsubscribe = settings.subscribe(renderBindings);
    eventCleanups.push(unsubscribe);
    cleanupTab = () => {
      if (pointerTimer !== undefined) window.clearTimeout(pointerTimer);
      offCapture();
      setMenuCapture(false);
      for (const cleanup of eventCleanups.splice(0)) cleanup();
      for (const cleanup of bindingCleanups.splice(0)) cleanup();
    };

    eventSection.body.append(
      eventHint,
      gamepadStatus,
      actionGrid,
      pointerReadout,
      eventLog,
      exitCapture,
    );
    bindingsSection.body.append(bindingsHint, bindingsList, bindingsReset);
    fragment.append(
      schemeSection.section,
      deviceSection.section,
      eventSection.section,
      bindingsSection.section,
    );
    return fragment as unknown as HTMLElement;
  };

  const gameplayTab = (): HTMLElement => {
    const fragment = document.createDocumentFragment();
    const gameplay = section(t('settings.gameplay.section'));
    const difficultyRow = difficulty();
    const languageRow = selectSetting(
      t('settings.gameplay.language'),
      'language',
      LOCALES.map((locale) => ({ value: locale.code, label: locale.label })),
      t('settings.gameplay.languageHint'),
      (value) => {
        void setLocale(value).then(() => {
          refreshChrome();
          setStatus(t('settings.gameplay.languageChanged'));
          void renderTab(activeTab);
        });
      },
    );

    gameplay.body.append(
      difficultyRow.row,
      languageRow.row,
      toggle(
        t('settings.gameplay.tutorials'),
        'showTutorials',
        t('settings.gameplay.tutorialsHint'),
      ).row,
    );
    fragment.append(gameplay.section);
    return fragment as unknown as HTMLElement;
  };

  const displayTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const display = section(t('settings.display.section'));
    const fullscreenRow = document.createElement('label');
    const fullscreenText = document.createElement('span');
    const fullscreenTitle = document.createElement('span');
    const fullscreenHint = document.createElement('span');
    const fullscreenInput = document.createElement('input');

    fullscreenRow.className = 'settings__row settings__row--toggle';
    fullscreenText.className = 'settings__text';
    fullscreenTitle.className = 'settings__label';
    fullscreenTitle.textContent = t('settings.display.fullscreen');
    fullscreenHint.className = 'settings__hint';
    fullscreenHint.textContent = t('settings.display.fullscreenHint');
    fullscreenText.append(fullscreenTitle, fullscreenHint);
    fullscreenInput.type = 'checkbox';
    fullscreenInput.className = 'settings__checkbox';
    fullscreenInput.checked = await isFullscreen();
    const syncFullscreen = (): void => {
      void isFullscreen()
        .then((active) => {
          fullscreenInput.checked = active;
        })
        .catch(() => {
          // Keep the last known state if the platform cannot report it.
        });
    };
    fullscreenInput.addEventListener('change', () => {
      void setFullscreen(fullscreenInput.checked).catch((error: unknown) => {
        fullscreenInput.checked = !fullscreenInput.checked;
        logLoad('settings: could not change fullscreen', error);
      });
    });
    window.addEventListener('carom:fullscreen', syncFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreen);
    window.addEventListener('focus', syncFullscreen);
    cleanupTab = () => {
      window.removeEventListener('carom:fullscreen', syncFullscreen);
      document.removeEventListener('fullscreenchange', syncFullscreen);
      window.removeEventListener('focus', syncFullscreen);
    };
    fullscreenRow.append(fullscreenText, fullscreenInput);
    display.body.append(
      fullscreenRow,
      toggle(t('settings.display.ballTrail'), 'ballTrail', t('settings.display.ballTrailHint')).row,
    );
    fragment.append(display.section);
    return fragment as unknown as HTMLElement;
  };

  const trophiesTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const room = await game.trophies();
    const summary = section(t('settings.trophies.section'));
    const progress = document.createElement('p');
    const filters = document.createElement('div');
    const list = document.createElement('div');
    const percent = Math.round(room.percent * 100);

    progress.className = 'settings__hint';
    progress.textContent = t('settings.trophies.progress', {
      earned: room.earned.length,
      total: room.size,
      percent,
    });
    filters.className = 'settings__filters';
    list.className = 'settings__trophies';

    const render = async (filter: 'all' | 'earned' | 'locked'): Promise<void> => {
      list.replaceChildren();

      const trophies = room.trophies.filter((trophy) => {
        if (filter === 'earned') return trophy.earned;
        if (filter === 'locked') return !trophy.earned;
        return true;
      });

      if (trophies.length === 0) {
        const empty = document.createElement('p');

        empty.className = 'settings__hint';
        empty.textContent = t('settings.trophies.empty');
        list.append(empty);
        return;
      }

      for (const trophy of trophies) {
        const card = document.createElement('article');
        const icon = document.createElement('img');
        const copy = document.createElement('div');
        const name = document.createElement('h4');
        const description = document.createElement('p');
        const meta = document.createElement('span');
        const image = await spriteUrl(
          game,
          trophy.earned ? trophy.achievement.earnedImage : trophy.achievement.lockedImage,
        );

        card.className = `settings__trophy${trophy.earned ? ' settings__trophy--earned' : ''}`;
        if (image !== undefined) icon.src = image;
        icon.alt = '';
        icon.draggable = false;
        copy.className = 'settings__trophy-copy';
        name.textContent = t(
          dumpKeys.achievementName(trophy.achievement.name),
          undefined,
          trophy.achievement.name,
        );
        description.textContent = t(
          dumpKeys.achievementDescription(trophy.achievement.name),
          undefined,
          trophy.achievement.description,
        );
        meta.className = 'settings__hint';
        meta.textContent = trophy.earned
          ? t('settings.trophies.earned')
          : trophy.locked
            ? t('settings.trophies.blocked')
            : t('settings.trophies.locked');
        copy.append(name, description, meta);
        card.append(icon, copy);
        list.append(card);
      }
    };

    for (const [id, label] of [
      ['all', t('settings.trophies.filterAll')],
      ['earned', t('settings.trophies.filterEarned')],
      ['locked', t('settings.trophies.filterLocked')],
    ] as const) {
      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'settings__filter';
      button.textContent = label;
      button.addEventListener('click', () => {
        for (const item of filters.querySelectorAll('button')) item.classList.remove('is-active');
        button.classList.add('is-active');
        void render(id);
      });
      if (id === 'all') button.classList.add('is-active');
      filters.append(button);
    }

    await render('all');
    summary.body.append(progress, filters, list);
    fragment.append(summary.section);
    return fragment as unknown as HTMLElement;
  };

  const helpTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const wrapper = section(t('settings.help.section'));
    const product = await game
      .document<ReflexiveObject>('uiOptions', 'Product Info')
      .catch(() => undefined);
    const productData = (product?.data ?? product ?? {}) as ReflexiveObject;
    const options = await game
      .document<ReflexiveObject>('uiOptions', 'Interface/HelpMenu/Help Menu Options')
      .catch(() => undefined);
    const optionsData = (options?.data ?? options ?? {}) as ReflexiveObject;
    const structureKey = optionsData?.['Structure Overlay'];
    const structure =
      typeof structureKey === 'string'
        ? await game.document<ReflexiveObject>('overlays', structureKey).catch(() => undefined)
        : undefined;
    const structureData = (structure?.data ?? structure ?? {}) as ReflexiveObject;
    const structureOverlays = structureData['Text Overlays'] as ReflexiveObject | undefined;
    const structureItems = structureOverlays?.['Array Item'];
    const structureList = (
      Array.isArray(structureItems) ? structureItems : structureItems ? [structureItems] : []
    ) as ReflexiveObject[];
    const buttonImage = (id: string, fallback: string): string => {
      const button = structureList.find((item) => item?.ID === id);

      return typeof button?.['Normal Image'] === 'string' ? button['Normal Image'] : fallback;
    };

    if (typeof productData?.['Product Name'] === 'string') {
      const info = document.createElement('p');

      info.className = 'settings__hint';
      info.textContent = t('settings.help.product', {
        name: t(dumpKeys.helpProductName, undefined, String(productData['Product Name'])),
        levels: String(productData['Number of Levels'] ?? 0),
      });
      wrapper.body.append(info);
    }

    const pageOverlays = optionsData?.['Page Frame Overlays List'] as ReflexiveObject | undefined;
    const pageList = pageOverlays?.['Page Frame Overlay'];
    let pages = (Array.isArray(pageList) ? pageList : pageList ? [pageList] : []).map(String);

    if (pages.length === 0) {
      pages = (await game.keys('overlays')).filter((key) => key.startsWith('Interface/HelpMenu/'));
    }

    const pagesHost = document.createElement('div');
    const sprites: Array<{ destroy(): void }> = [];
    const navs: Array<{
      prev: HTMLButtonElement;
      next: HTMLButtonElement;
      indicator: HTMLSpanElement;
    }> = [];
    let current = 0;

    const previousCleanup = cleanupTab;
    cleanupTab = () => {
      for (const sprite of sprites) sprite.destroy();
      sprites.length = 0;
      previousCleanup?.();
    };

    const prevKey = buttonImage('PrevButton', 'Interface/HelpMenu/LeftNormal');
    const nextKey = buttonImage('NextButton', 'Interface/HelpMenu/RightNormal');
    const [prevUrl, nextUrl] = await Promise.all([
      spriteUrl(game, prevKey),
      spriteUrl(game, nextKey),
    ]);

    const syncNav = (): void => {
      for (const nav of navs) {
        nav.indicator.textContent =
          pages.length === 0 ? '0 / 0' : `${current + 1} / ${pages.length}`;
        nav.prev.disabled = current === 0;
        nav.next.disabled = current >= pages.length - 1;
      }
    };

    const goToPage = (nextIndex: number): void => {
      if (nextIndex < 0 || nextIndex >= pages.length || nextIndex === current) return;
      current = nextIndex;
      void renderPage();
    };

    const createNav = (): HTMLElement => {
      const nav = document.createElement('div');
      const prev = document.createElement('button');
      const next = document.createElement('button');
      const prevIcon = document.createElement('img');
      const nextIcon = document.createElement('img');
      const indicator = document.createElement('span');

      if (prevUrl !== undefined) prevIcon.src = prevUrl;
      if (nextUrl !== undefined) nextIcon.src = nextUrl;
      prevIcon.alt = t('settings.help.prev');
      nextIcon.alt = t('settings.help.next');
      prevIcon.draggable = false;
      nextIcon.draggable = false;

      prev.type = 'button';
      prev.className = 'settings__help-nav';
      prev.append(prevIcon);
      prev.addEventListener('click', () => goToPage(current - 1));
      next.type = 'button';
      next.className = 'settings__help-nav';
      next.append(nextIcon);
      next.addEventListener('click', () => goToPage(current + 1));
      indicator.className = 'settings__hint';
      nav.className = 'settings__help-nav-row';
      nav.append(prev, indicator, next);
      navs.push({ prev, next, indicator });
      syncNav();

      return nav;
    };

    const topNav = createNav();
    const bottomNav = createNav();

    const renderPage = async (): Promise<void> => {
      for (const sprite of sprites) sprite.destroy();
      sprites.length = 0;
      pagesHost.replaceChildren();
      body.scrollTop = 0;
      const key = pages[current];

      if (key === undefined) {
        const empty = document.createElement('p');

        empty.className = 'settings__hint';
        empty.textContent = t('settings.help.noPages');
        pagesHost.append(empty);
        syncNav();
        return;
      }

      const page = await game.document<ReflexiveObject>('overlays', key).catch(() => undefined);
      const data = (page?.data ?? page ?? {}) as ReflexiveObject;
      const overlays = data['Text Overlays'] as ReflexiveObject | undefined;
      const raw = overlays?.['Array Item'];
      const items = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter(
        (item: unknown) => item !== null && typeof item === 'object',
      ) as ReflexiveObject[];
      const grid = document.createElement('div');
      const title = document.createElement('h4');

      grid.className = 'settings__help-grid';
      title.className = 'settings__help-title';
      title.textContent = t('settings.help.page', {
        current: current + 1,
        total: pages.length,
      });

      let entry: HTMLElement | undefined;
      let textIndex = 0;

      for (const item of items) {
        if (
          item.__class__ === 'CFrameOverlaySequenceOverlay' &&
          typeof item.Sequence === 'string'
        ) {
          const card = document.createElement('article');
          const [url, sequence] = await Promise.all([
            spriteUrl(game, item.Sequence),
            spriteSequence(game, item.Sequence),
          ]);
          const sprite = createAnimatedSprite({
            width: 48,
            height: 36,
            className: 'settings__help-image',
          });

          sprite.set(url, sequence);
          sprites.push(sprite);
          card.className = 'settings__help-entry';
          card.append(sprite.element);
          grid.append(card);
          entry = card;
          continue;
        }

        if (
          item.__class__ !== 'CFrameOverlayTextOverlay' ||
          typeof item['Text String'] !== 'string'
        ) {
          continue;
        }

        const font = String(item['Text Font'] ?? '');
        const rawText = item['Text String'].trim();

        if (rawText.length === 0) continue;

        const text = t(dumpKeys.helpPage(key, textIndex), undefined, rawText);

        textIndex += 1;

        if (font.includes('Header')) {
          const heading = document.createElement('h5');

          heading.className = 'settings__help-heading';
          heading.textContent = text;
          grid.append(heading);
          entry = undefined;
          continue;
        }

        if (entry === undefined) {
          const paragraph = document.createElement('p');

          paragraph.className = 'settings__help-text';
          paragraph.textContent = text;
          grid.append(paragraph);
          continue;
        }

        const paragraph = document.createElement('p');

        paragraph.className = 'settings__help-description';
        paragraph.textContent = text;
        entry.append(paragraph);
        entry = undefined;
      }

      pagesHost.replaceChildren(title, grid);
      syncNav();
    };

    wrapper.body.append(topNav, pagesHost, bottomNav);
    await renderPage();
    fragment.append(wrapper.section);
    return fragment as unknown as HTMLElement;
  };

  const editorsTab = (): HTMLElement => {
    const fragment = document.createDocumentFragment();
    const editor = section(t('settings.editors.section'));

    editor.body.append(
      toggle(t('settings.editors.handles'), 'showHandles', t('settings.editors.handlesHint')).row,
      toggle(t('settings.editors.snap'), 'snapToGrid', t('settings.editors.snapHint')).row,
    );
    fragment.append(editor.section);
    return fragment as unknown as HTMLElement;
  };

  const creditsTab = async (): Promise<HTMLElement> => {
    const fragment = document.createDocumentFragment();
    const wrapper = section(t('settings.credits.section'));
    const requestId = renderId;
    const entries = await game.credits();

    if (requestId !== renderId) return fragment as unknown as HTMLElement;

    wrapper.section.classList.add('settings__section--credits');
    const list = document.createElement('div');

    list.className = 'settings__credits';
    for (const [index, entry] of entries.entries()) {
      if (entry.type === 'frame') {
        const key = `Interface/Credits Art/${entry.value}`;
        const [url, hotspot] = await Promise.all([spriteUrl(game, key), spriteHotspot(game, key)]);

        if (url === undefined) continue;
        const image = document.createElement('img');

        image.className = 'settings__credit-logo';
        image.src = url;
        image.alt = entry.value;
        image.draggable = false;
        if (hotspot !== undefined && (hotspot.x !== 0 || hotspot.y !== 0)) {
          image.style.transform = `translate(${-hotspot.x}px, ${-hotspot.y}px)`;
        }
        list.append(image);
        continue;
      }

      const line = document.createElement('p');
      const text = t(dumpKeys.credits(index), undefined, entry.value);

      if (text.startsWith('_')) {
        line.className = 'settings__credit-heading';
        line.textContent = text.slice(1);
      } else if (text.startsWith('+')) {
        line.className = 'settings__credit-role';
        line.textContent = text.slice(1);
      } else {
        line.className = 'settings__credit-name';
        line.textContent = text;
      }
      list.append(line);
    }

    const viewport = document.createElement('div');

    viewport.className = 'settings__credits-viewport';
    viewport.append(list);
    wrapper.body.append(viewport);
    fragment.append(wrapper.section);

    // Credits scroll from top to bottom automatically after a short pause.
    // Everything else (wheel, dragging the scrollbar, touch) stops the
    // animation and leaves the viewport under the player's control.
    let frame = 0;
    let startedAt: number | null = null;
    let last = 0;
    let offset = 0;
    let stopped = false;
    const speed = 32;
    const delay = 3000;

    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      window.cancelAnimationFrame(frame);
      window.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', stop);
      viewport.removeEventListener('scroll', onScroll);
    };

    const onWheel = (event: WheelEvent): void => {
      if (event.deltaY !== 0) stop();
    };

    const onScroll = (): void => {
      if (Math.abs(viewport.scrollTop - offset) > 1) stop();
    };

    const tick = (now: number): void => {
      if (stopped) return;

      if (startedAt === null) startedAt = now;

      if (last !== 0 && now - startedAt >= delay) {
        const distance = list.scrollHeight - viewport.clientHeight;

        if (distance > 0) {
          offset = (offset + (speed * (now - last)) / 1000) % distance;
          viewport.scrollTop = offset;
        }
      }

      last = now;
      frame = window.requestAnimationFrame(tick);
    };

    viewport.scrollTop = 0;
    window.addEventListener('wheel', onWheel, { passive: true });
    viewport.addEventListener('pointerdown', stop);
    viewport.addEventListener('scroll', onScroll, { passive: true });
    cleanupTab = () => stop();
    frame = window.requestAnimationFrame(tick);

    return fragment as unknown as HTMLElement;
  };

  const builders: Record<SettingsTab, () => HTMLElement | Promise<HTMLElement>> = {
    sound: soundTab,
    controls: controlsTab,
    gameplay: gameplayTab,
    display: displayTab,
    mainMenu: mainMenuTab,
    mods: modsTab,
    editors: editorsTab,
    trophies: trophiesTab,
    help: helpTab,
    credits: creditsTab,
  };

  function refreshChrome(): void {
    title.textContent = t('settings.title');
    subtitle.textContent = t('settings.subtitle');

    for (const tab of TABS) {
      const button = tabButtons.get(tab.id);

      if (button !== undefined) button.textContent = t(tab.labelKey);
    }

    reset.textContent = t('settings.reset');
    reset.title = TAB_SETTINGS[activeTab].length > 0 ? '' : t('settings.resetTitle');
    syncModsChanged();
  }

  const renderTab = async (tab: SettingsTab): Promise<void> => {
    activeTab = tab;
    const id = ++renderId;
    const resettable = TAB_SETTINGS[tab].length > 0;

    cleanupTab?.();
    cleanupTab = undefined;

    reset.disabled = !resettable;
    reset.title = resettable ? '' : t('settings.resetTitle');

    for (const [key, button] of tabButtons) {
      const active = key === tab;

      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }

    body.replaceChildren();
    const loading = document.createElement('p');

    loading.className = 'settings__hint';
    loading.textContent = t('settings.loading');
    body.append(loading);

    try {
      const content = await builders[tab]();

      if (id !== renderId) return;
      body.replaceChildren(content);
    } catch (error) {
      if (id !== renderId) return;
      const message = document.createElement('p');

      message.className = 'settings__hint';
      message.textContent = error instanceof Error ? error.message : String(error);
      body.replaceChildren(message);
    }
  };

  overlay.className = 'settings';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'settings-title');

  panel.className = 'settings__panel';
  header.className = 'settings__header';
  title.className = 'settings__title';
  title.id = 'settings-title';
  title.textContent = t('settings.title');
  subtitle.className = 'settings__subtitle';
  subtitle.textContent = t('settings.subtitle');
  header.append(title, subtitle);

  tabs.className = 'settings__tabs';
  tabs.setAttribute('role', 'tablist');
  for (const tab of TABS) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'settings__tab';
    button.textContent = t(tab.labelKey);
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(tab.id === activeTab));
    button.addEventListener('click', () => {
      if (tab.id !== activeTab) void renderTab(tab.id);
    });
    tabButtons.set(tab.id, button);
    tabs.append(button);
  }

  body.className = 'settings__body';
  body.setAttribute('role', 'tabpanel');

  footer.className = 'settings__footer';
  status.className = 'settings__status';
  status.setAttribute('role', 'status');
  status.textContent = t('settings.status');

  actions.className = 'settings__actions';

  reset.type = 'button';
  reset.className = 'settings__button settings__button--ghost';
  reset.textContent = t('settings.reset');
  reset.addEventListener('click', () => {
    const keys = TAB_SETTINGS[activeTab];

    if (keys.length === 0) return;

    settings.reset(keys);
    logLoad(`settings: reset ${activeTab} to defaults`);

    if (keys.includes('language')) {
      void setLocale(settings.get('language')).then(() => {
        refreshChrome();
        setStatus(t('settings.resetDone'));
        void renderTab(activeTab);
      });
      return;
    }

    setStatus(t('settings.resetDone'));
    void renderTab(activeTab);
  });

  back.type = 'button';
  back.className = 'settings__button';
  back.textContent = t('settings.back');
  back.addEventListener('click', close);

  function syncModsChanged(): void {
    if (modsNotice !== undefined) modsNotice.hidden = !modsChanged;

    back.textContent = modsChanged ? t('settings.restart') : t('settings.back');
    back.classList.toggle('settings__button--restart', modsChanged);
    back.title = modsChanged ? t('settings.restartTitle') : '';
    back.setAttribute('aria-label', modsChanged ? t('settings.restartAria') : t('settings.back'));
  }

  const stopLocale = onLocaleChange(() => {
    refreshChrome();
  });

  actions.append(reset, back);
  footer.append(status, actions);
  panel.append(header, tabs, body, footer);
  overlay.append(panel);
  document.body.append(overlay);

  let closing = false;

  function close(): void {
    if (closing) return;
    closing = true;
    if (testTimer !== undefined) window.clearTimeout(testTimer);
    cleanupTab?.();
    cleanupTab = undefined;
    stopLocale();
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => overlay.remove());

    if (modsChanged) {
      window.setTimeout(() => window.location.reload(), 0);
    }

    document.body.classList.add('cursor-default');
    window.requestAnimationFrame(() => {
      document.body.classList.remove('cursor-default');
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') close();
  }

  window.addEventListener('keydown', onKeyDown);
  window.requestAnimationFrame(() => back.focus({ preventScroll: true }));
  await renderTab(activeTab);

  return overlay;
}
