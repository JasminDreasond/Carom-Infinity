/**
 * Background music manager of the client.
 *
 * The tracks live in the dump, so they are read through `Game#audio()` and
 * played from a `blob:` URL: the same code works for a folder and for
 * `r-dump.dat`. This module owns the track currently playing; callers only
 * ask for a track to start.
 *
 * @module web/audio/music
 */

import type { Game } from '#api/Game.js';

import { logLoad } from '#web/utils/log.js';

/** The track that is playing, so asking for it again does not restart it. */
let current: { key: string; audio: HTMLAudioElement; url: string } | undefined;

/** Finds the manifest key of a track. */
async function findTrack(game: Game, name: string): Promise<string | undefined> {
  const wanted = name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const keys = await game.keys('audio');

  return (
    keys.find((key) => key.toLowerCase() === wanted) ??
    keys.find((key) => key.toLowerCase() === `music/${wanted}`) ??
    keys.find((key) => key.toLowerCase().endsWith(`/${wanted}`))
  );
}

/**
 * Starts a track from the dump.
 *
 * @param game Game whose audio manifest is searched.
 * @param name Logical track name, e.g. `Music/Theme`.
 * @returns Resolves once playback has been requested.
 */
export async function playMusic(game: Game, name: string): Promise<void> {
  try {
    const key = await findTrack(game, name);

    if (key === undefined) {
      logLoad(`music: ${name} is not in the dump`);
      return;
    }

    if (current?.key === key) return;

    const bytes = await game.audio(key);
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'audio/ogg' }));
    const audio = new Audio(url);

    audio.loop = true;
    audio.volume = 0.6;
    current = { key, audio, url };

    await audio.play().catch((error: unknown) => {
      logLoad(`music: could not play ${name}`, error);
    });

    logLoad(`music: playing ${key}`);
  } catch (error) {
    logLoad(`music: could not start ${name}`, error);
  }
}
