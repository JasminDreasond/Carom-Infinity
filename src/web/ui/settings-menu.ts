/**
 * The Options screen.
 *
 * Every control writes straight to the shared settings store, which saves the
 * file and notifies the audio engine. Closing the dialog therefore never loses
 * a change, and the defaults button puts everything back in one click.
 *
 * @module web/ui/settings-menu
 */

import type { Game } from '#api/Game.js';
import { LEVELS } from '#data/Difficulty.js';

import { playSound } from '#web/audio/sfx.js';
import { isFullscreen, setFullscreen } from '#web/input/shortcuts.js';
import { logLoad } from '#web/utils/log.js';
import { settings, type SettingKey } from '#web/utils/settings.js';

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

/**
 * Builds a range row.
 *
 * @param label Visible label.
 * @param key Setting the range writes.
 * @param disabled When true the range is shown disabled.
 * @returns The row and its input.
 */
function range(
  label: string,
  key: SettingKey,
  onCommit?: () => void,
): { row: HTMLElement; sync: () => void } {
  const row = document.createElement('label');
  const head = document.createElement('span');
  const title = document.createElement('span');
  const value = document.createElement('output');
  const input = document.createElement('input');

  row.className = 'settings__row settings__row--range';
  head.className = 'settings__range-head';
  title.className = 'settings__label';
  title.textContent = label;
  value.className = 'settings__value';
  head.append(title, value);

  input.type = 'range';
  input.className = 'settings__range';
  input.min = '0';
  input.max = '100';
  input.step = '1';

  const sync = (): void => {
    const percent = Math.min(100, Math.max(0, Number(input.value) || 0));

    input.value = String(percent);
    value.textContent = `${percent}%`;
    settings.set(key, percent / 100);
  };

  const refresh = (): void => {
    input.value = String(Math.round(Number(settings.get(key)) * 100));
    value.textContent = `${input.value}%`;
  };

  input.addEventListener('input', () => {
    sync();
    onCommit?.();
  });
  input.addEventListener('change', () => {
    sync();
    logLoad(`settings: ${key} = ${input.value}%`);
    onCommit?.();
  });

  row.append(head, input);
  refresh();

  return { row, sync: refresh };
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
  title.textContent = 'Starting difficulty';
  select.className = 'settings__select';

  for (const level of LEVELS) {
    const option = document.createElement('option');

    option.value = String(level.id);
    option.textContent = level.name;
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
 * Opens the Options dialog over the menu.
 *
 * @param _game Game the menu belongs to.
 * @returns The overlay element.
 */
export async function showSettingsMenu(game: Game): Promise<HTMLElement> {
  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const subtitle = document.createElement('p');
  const body = document.createElement('div');
  const footer = document.createElement('footer');
  const status = document.createElement('p');
  const actions = document.createElement('div');
  const reset = document.createElement('button');
  const back = document.createElement('button');

  overlay.className = 'settings';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'settings-title');

  panel.className = 'settings__panel';
  header.className = 'settings__header';
  title.className = 'settings__title';
  title.id = 'settings-title';
  title.textContent = 'Options';
  subtitle.className = 'settings__subtitle';
  subtitle.textContent = 'Adjust the sound, gameplay and editor defaults.';
  header.append(title, subtitle);

  body.className = 'settings__body';

  const toggleInputs: Array<[HTMLInputElement, SettingKey]> = [];
  const track = (control: ToggleControl, key: SettingKey): ToggleControl => {
    toggleInputs.push([control.input, key]);

    return control;
  };

  const audio = document.createElement('section');
  const audioTitle = document.createElement('h3');
  audio.className = 'settings__section';
  audioTitle.className = 'settings__section-title';
  audioTitle.textContent = 'Audio';
  const musicToggle = track(
    toggle('Music', 'musicEnabled', 'Play the background music.'),
    'musicEnabled',
  );
  const musicRange = range('Music volume', 'music');
  let testTimer: number | undefined;
  const playTestSound = (): void => {
    if (testTimer !== undefined) window.clearTimeout(testTimer);

    testTimer = window.setTimeout(() => {
      testTimer = undefined;
      void playSound(game, 'Sounds/UI/Button Switch').catch((error: unknown) => {
        logLoad('settings: could not play test sound', error);
      });
    }, 100);
  };

  const soundToggle = track(
    toggle('Sound effects', 'soundEnabled', 'Play interface and game effects.'),
    'soundEnabled',
  );
  soundToggle.input.addEventListener('change', () => {
    if (soundToggle.input.checked) playTestSound();
  });
  const soundRange = range('Sound volume', 'sound', playTestSound);
  audio.append(audioTitle, musicToggle.row, musicRange.row, soundToggle.row, soundRange.row);

  const display = document.createElement('section');
  const displayTitle = document.createElement('h3');
  const fullscreenRow = document.createElement('label');
  const fullscreenText = document.createElement('span');
  const fullscreenTitle = document.createElement('span');
  const fullscreenHint = document.createElement('span');
  const fullscreenInput = document.createElement('input');
  display.className = 'settings__section';
  displayTitle.className = 'settings__section-title';
  displayTitle.textContent = 'Display';
  fullscreenRow.className = 'settings__row settings__row--toggle';
  fullscreenText.className = 'settings__text';
  fullscreenTitle.className = 'settings__label';
  fullscreenTitle.textContent = 'Fullscreen';
  fullscreenHint.className = 'settings__hint';
  fullscreenHint.textContent = 'Play in full screen. You can also press F11 to toggle it.';
  fullscreenText.append(fullscreenTitle, fullscreenHint);
  fullscreenInput.type = 'checkbox';
  fullscreenInput.className = 'settings__checkbox';
  fullscreenInput.checked = await isFullscreen();
  fullscreenInput.addEventListener('change', () => {
    void setFullscreen(fullscreenInput.checked).catch((error: unknown) => {
      fullscreenInput.checked = !fullscreenInput.checked;
      logLoad('settings: could not change fullscreen', error);
    });
  });
  fullscreenRow.append(fullscreenText, fullscreenInput);
  display.append(displayTitle, fullscreenRow);

  const gameplay = document.createElement('section');
  const gameplayTitle = document.createElement('h3');
  const difficultyRow = difficulty();
  gameplay.className = 'settings__section';
  gameplayTitle.className = 'settings__section-title';
  gameplayTitle.textContent = 'Gameplay';
  gameplay.append(
    gameplayTitle,
    difficultyRow.row,
    track(
      toggle('Show tutorials', 'showTutorials', 'Show the tutorial pages during play.'),
      'showTutorials',
    ).row,
    track(toggle('Ball trail', 'ballTrail', 'Draw the trail behind the ball.'), 'ballTrail').row,
  );

  const editor = document.createElement('section');
  const editorTitle = document.createElement('h3');
  editor.className = 'settings__section';
  editorTitle.className = 'settings__section-title';
  editorTitle.textContent = 'Level editor';
  editor.append(
    editorTitle,
    track(
      toggle('Show handles', 'showHandles', 'Show the rotate and scale handles.'),
      'showHandles',
    ).row,
    track(
      toggle('Snap to grid', 'snapToGrid', 'Snap bricks to the grid while dragging.'),
      'snapToGrid',
    ).row,
  );

  body.append(audio, display, gameplay, editor);

  footer.className = 'settings__footer';
  status.className = 'settings__status';
  status.setAttribute('role', 'status');
  status.textContent = 'Changes are saved automatically.';

  actions.className = 'settings__actions';

  reset.type = 'button';
  reset.className = 'settings__button settings__button--ghost';
  reset.textContent = 'Reset defaults';
  reset.addEventListener('click', () => {
    const values = settings.reset();

    musicToggle.input.checked = Boolean(values.musicEnabled);
    soundToggle.input.checked = Boolean(values.soundEnabled);
    musicRange.sync();
    soundRange.sync();
    difficultyRow.select.value = String(values.difficulty);

    for (const [input, key] of toggleInputs) input.checked = Boolean(values[key]);

    status.textContent = 'Defaults restored.';
    logLoad('settings: reset to defaults');
  });

  back.type = 'button';
  back.className = 'settings__button';
  back.textContent = 'Back';
  back.addEventListener('click', close);

  actions.append(reset, back);
  footer.append(status, actions);
  panel.append(header, body, footer);
  overlay.append(panel);
  document.body.append(overlay);

  const syncFullscreen = (): void => {
    void isFullscreen()
      .then((active) => {
        fullscreenInput.checked = active;
      })
      .catch(() => {
        // The checkbox keeps its last known state when the platform refuses.
      });
  };

  function close(): void {
    if (testTimer !== undefined) window.clearTimeout(testTimer);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('carom:fullscreen', syncFullscreen);
    document.removeEventListener('fullscreenchange', syncFullscreen);
    overlay.remove();

    document.body.classList.add('cursor-default');
    window.requestAnimationFrame(() => {
      document.body.classList.remove('cursor-default');
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') close();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('carom:fullscreen', syncFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreen);
  window.requestAnimationFrame(() => back.focus({ preventScroll: true }));

  return overlay;
}
