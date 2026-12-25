/**
 * One-shot sound effects read from the dump.
 *
 * Unlike the background music, an effect is played once and the element is
 * discarded: the bytes come from `Game#audio()` so the same code works for a
 * folder and for `r-dump.dat`.
 *
 * @module web/audio/sfx
 */

import type { Game } from '#api/Game.js';

import { findAudioKey } from '#web/audio/library.js';
import { whenUserActivated } from '#web/utils/activation.js';
import { loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';
import { soundVolume } from '#web/utils/settings.js';

/** Default playback volume of an effect. */
const VOLUME = 0.7;

/** Counter that keeps overlapping plays of the same sound in separate entries. */
let playback = 0;

/**
 * Plays a sound from the dump once.
 *
 * @param game Game whose audio manifest is searched.
 * @param name Logical sound name, e.g. `Sounds/UI/Select New Ship`.
 * @param volume Playback volume, from `0` to `1`.
 * @returns Resolves once playback has been requested.
 */
export async function playSound(game: Game, name: string, volume = VOLUME): Promise<void> {
  const master = soundVolume();

  if (master <= 0) return;

  const key = await findAudioKey(game, name);

  if (key === undefined) return;

  const cacheKey = `sfx:${key}:${(playback += 1)}`;
  const url = await loadMediaBytes(cacheKey, 'audio/ogg', () => game.audio(key), { key });
  const audio = new Audio(url);
  let cleaned = false;

  audio.volume = Math.min(1, Math.max(0, volume * master));

  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    releaseMedia(cacheKey);
  };

  audio.addEventListener('ended', cleanup, { once: true });
  audio.addEventListener('error', cleanup, { once: true });

  try {
    await whenUserActivated();
    await audio.play();
  } catch (error) {
    cleanup();
    throw error;
  }
}
