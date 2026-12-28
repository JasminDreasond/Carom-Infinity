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

import { findAudioKey } from '#web/audio/library.js';
import { whenUserActivated } from '#web/utils/activation.js';
import { logLoad } from '#web/utils/log.js';
import { loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';
import { musicVolume, settings } from '#web/utils/settings.js';

/** Tracks the main menu can play, in the order the Options screen lists them. */
export const MENU_MUSIC_TRACKS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'Music/Theme', label: 'Default theme (Ricochet Infinity)' },
  { value: 'Music/Rock/Rockfast', label: 'Ricochet Xtreme theme' },
];

/** The track that is playing, so asking for it again does not restart it. */
let current: { key: string; audio: HTMLAudioElement; url: string } | undefined;

/** Last track requested, so unmuting can start it even after a failed play(). */
let last: { game: Game; name: string } | undefined;

/**
 * Applies the current volume and mute state to the active track.
 *
 * @returns Nothing.
 */
function applyVolume(): void {
  const volume = musicVolume();

  if (current === undefined) {
    if (volume > 0 && last !== undefined) void playMusic(last.game, last.name);
    return;
  }

  const { audio } = current;

  // Mute by volume instead of pausing: pausing and resuming a media element
  // after a settings toggle can be rejected by the browser's autoplay policy,
  // leaving the checkbox on with silence. A silent track is still the same
  // playback, so unmuting always works.
  audio.muted = volume <= 0;
  audio.volume = volume;

  if (volume > 0 && audio.paused) {
    void whenUserActivated()
      .then(() => audio.play())
      .catch((error: unknown) => {
        logLoad(`music: could not resume ${current?.key ?? 'track'}`, error);
      });
  }
}

settings.subscribe(applyVolume);

/**
 * Resolves the main menu track, picking a random one when shuffle is enabled.
 *
 * @returns The audio manifest key of the track to play.
 */
export function menuMusicTrack(): string {
  const fallback = MENU_MUSIC_TRACKS[0].value;
  const selected = String(settings.get('menuMusic') || fallback);
  const known = MENU_MUSIC_TRACKS.some((track) => track.value === selected) ? selected : fallback;

  if (!settings.get('menuMusicShuffle')) return known;

  const index = Math.floor(Math.random() * MENU_MUSIC_TRACKS.length);

  return MENU_MUSIC_TRACKS[index]?.value ?? fallback;
}

/**
 * Starts the main menu music, honouring the shuffle option.
 *
 * @param game Game whose audio manifest is searched.
 * @returns Resolves once playback has been requested.
 */
export async function playMenuMusic(game: Game): Promise<void> {
  await playMusic(game, menuMusicTrack());
}

/**
 * Starts a track from the dump.
 *
 * @param game Game whose audio manifest is searched.
 * @param name Logical track name, e.g. `Music/Theme`.
 * @returns Resolves once playback has been requested.
 */
export async function playMusic(game: Game, name: string): Promise<void> {
  last = { game, name };

  try {
    const key = await findAudioKey(game, name);

    if (key === undefined) {
      logLoad(`music: ${name} is not in the dump`);
      return;
    }

    if (current?.key === key) {
      applyVolume();
      return;
    }

    if (current !== undefined) {
      current.audio.pause();
      releaseMedia(`audio:${current.key}`);
    }

    const url = await loadMediaBytes(`audio:${key}`, 'audio/ogg', () => game.audio(key), { key });
    const audio = new Audio(url);

    audio.loop = true;
    audio.volume = musicVolume();
    audio.muted = audio.volume <= 0;
    current = { key, audio, url };

    // Start the track even when it is muted: a silent track is already
    // playing when the player enables music, so the checkbox only has to
    // unmute it. Calling play() only after the click can be rejected by the
    // browser's autoplay policy and leave the checkbox on with silence.
    await whenUserActivated();
    await audio.play().catch((error: unknown) => {
      logLoad(`music: could not play ${name}`, error);
    });

    logLoad(`music: playing ${key}`);
  } catch (error) {
    logLoad(`music: could not start ${name}`, error);
  }
}
