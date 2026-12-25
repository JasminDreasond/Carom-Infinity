/**
 * The first-run prompt that names the player's save.
 *
 * A fresh installation has no `Stats.dat`, so there is nothing to call the
 * player yet. The prompt is deliberately modal and has no cancel: the menu is
 * only shown after a name has been written to the save.
 *
 * @module web/ui/player-name
 */

import type { Game } from '#api/Game.js';
import type { Profile } from '#api/Profile.js';

import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';

/** Longest name the prompt accepts. */
export const MAX_PLAYER_NAME = 24;

/**
 * Whether a profile still needs a name before the menu can open.
 *
 * A blank profile has no player at all; a save written by an older build may
 * have a player with an empty name, which is just as unplayable.
 *
 * @param profile Profile to inspect.
 * @returns `true` when the prompt must be shown.
 */
export function needsPlayerName(profile: Profile): boolean {
  return !profile.exists || profile.name.trim().length === 0;
}

/**
 * Asks for the player's name and writes the first save.
 *
 * @param game Game whose profile is being created.
 * @returns Resolves with the saved profile once the name is stored.
 */
export async function promptForPlayerName(game: Game): Promise<Profile> {
  logLoad('profile: no save found, asking for a player name');

  const overlay = document.createElement('div');
  const panel = document.createElement('form');
  const title = document.createElement('h2');
  const text = document.createElement('p');
  const label = document.createElement('label');
  const input = document.createElement('input');
  const error = document.createElement('p');
  const actions = document.createElement('div');
  const submit = document.createElement('button');

  overlay.className = 'player-name';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'player-name-title');

  panel.className = 'player-name__panel';
  panel.noValidate = true;

  title.className = 'player-name__title';
  title.id = 'player-name-title';
  title.textContent = 'Choose your pilot name';

  text.className = 'player-name__text';
  text.textContent = 'This name is saved with your progress. You can change it later.';

  label.className = 'player-name__field';
  label.htmlFor = 'player-name-input';
  label.textContent = 'Player name';

  input.className = 'player-name__input';
  input.id = 'player-name-input';
  input.name = 'name';
  input.type = 'text';
  input.maxLength = MAX_PLAYER_NAME;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.required = true;
  input.placeholder = 'Player';

  error.className = 'player-name__error';
  error.setAttribute('role', 'alert');
  error.hidden = true;

  actions.className = 'player-name__actions';

  submit.className = 'player-name__submit';
  submit.type = 'submit';
  submit.textContent = 'Save and continue';

  actions.append(submit);
  panel.append(title, text, label, input, error, actions);
  overlay.append(panel);
  document.body.append(overlay);

  // The prompt is the only way forward: Escape must not dismiss it.
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.preventDefault();
  });

  window.requestAnimationFrame(() => input.focus({ preventScroll: true }));

  return new Promise<Profile>((resolve) => {
    let saving = false;

    panel.addEventListener('submit', (event) => {
      event.preventDefault();
      if (saving) return;

      const name = input.value.trim();

      if (name.length === 0) {
        error.textContent = 'Enter a name for your save.';
        error.hidden = false;
        input.focus({ preventScroll: true });
        return;
      }

      saving = true;
      error.hidden = true;
      submit.disabled = true;

      void game
        .createProfile(name)
        .then((profile) => {
          logLoad(`profile: save created for ${profile.name}`);
          closeModal(overlay, () => {
            overlay.remove();
            resolve(profile);
          });
        })
        .catch((cause: unknown) => {
          saving = false;
          submit.disabled = false;
          error.textContent =
            cause instanceof Error ? cause.message : 'The save could not be written.';
          error.hidden = false;
          logLoad('profile: could not save the new profile', cause);
        });
    });
  });
}
