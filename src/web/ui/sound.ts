/**
 * The sounds the client plays, as opposed to the ones the game does.
 *
 * A game sound is a document of the dump (`Game#audio()`); these are the few
 * files that belong to the client itself, live in `src/audio/` and are
 * committed with it.
 *
 * @module web/ui/sound
 */

import errorSound from '../../audio/344687__korground__error-sound.wav';

/** How loud the client is, from `0` to `1`. */
const VOLUME = 0.5;

/**
 * Plays a sound once.
 *
 * A browser only allows a sound after the player has interacted with the page,
 * so a rejected promise is the normal answer on a cold load and not something
 * the caller has to handle: the panel that called it works with or without it.
 *
 * @param source URL of the sound.
 * @returns Resolves once the sound was handed to the output.
 */
export async function play(source: string): Promise<void> {
  const audio = new Audio(source);

  audio.volume = VOLUME;

  await audio.play();
}

/**
 * Plays the sound of a window that has nothing to show.
 *
 * @returns Resolves once the sound was handed to the output, or was refused.
 */
export async function playError(): Promise<void> {
  await play(errorSound).catch(() => {
    // A tab that was never clicked on is not allowed to make a sound, and the
    // panel says the same thing without it.
  });
}
