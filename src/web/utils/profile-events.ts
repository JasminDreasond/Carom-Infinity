/**
 * Event dispatched when the active player profile changes.
 *
 * The main menu is built once and keeps the ship/ball slot DOM alive, so
 * switching profiles in the quest picker has to tell it to reload the
 * unlocked options and the selected ship and ball.
 *
 * @module web/utils/profile-events
 */

/** Window event fired after a profile is selected, created, renamed or deleted. */
export const PROFILE_EVENT = 'carom:profile';

/** Notifies listeners that the active profile changed. */
export function notifyProfileChanged(): void {
  window.dispatchEvent(new CustomEvent(PROFILE_EVENT));
}
