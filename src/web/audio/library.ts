/**
 * Looks up a sound in the audio manifest.
 *
 * The dump names sounds by their logical path (`Sounds/UI/Select New Ship`),
 * while the manifest can carry the `Sounds/` prefix or not. Keeping the lookup
 * in one place makes music and effects agree on what a track name means.
 *
 * @module web/audio/library
 */

import type { Game } from '#api/Game.js';

/**
 * Finds the manifest key of a sound.
 *
 * @param game Game whose audio manifest is searched.
 * @param name Logical track name, e.g. `Sounds/UI/Select New Ship`.
 * @returns The manifest key, or `undefined` when the dump has no such sound.
 */
export async function findAudioKey(game: Game, name: string): Promise<string | undefined> {
  const wanted = name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const keys = await game.keys('audio');

  return (
    keys.find((key) => key.toLowerCase() === wanted) ??
    keys.find((key) => key.toLowerCase() === `music/${wanted}`) ??
    keys.find((key) => key.toLowerCase().endsWith(`/${wanted}`))
  );
}
