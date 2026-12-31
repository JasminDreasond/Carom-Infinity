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
import { t } from '#web/i18n/index.js';
import { whenUserActivated } from '#web/utils/activation.js';
import { logLoad } from '#web/utils/log.js';
import { loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';
import { musicVolume, settings } from '#web/utils/settings.js';

/** A track the main menu can play. */
export interface MenuMusicTrack {
  /** Value stored in the `menuMusic` setting. */
  readonly value: string;
  /** Label shown in the Options screen. */
  readonly label: string;
}

/** Built-in tracks the main menu can play. */
export const MENU_MUSIC_TRACKS: ReadonlyArray<MenuMusicTrack> = [
  { value: 'Music/Theme', label: t('music.defaultTheme') },
  { value: 'Music/Rock/Rockfast', label: t('music.xtremeTheme') },
];

/**
 * Every track the main menu can play: the built-in themes plus the tracks
 * contributed by the enabled mods.
 *
 * @param game Game whose mods are read.
 * @returns The tracks, in the order the Options screen lists them.
 */
export function menuMusicTracks(game?: Game): MenuMusicTrack[] {
  const tracks: MenuMusicTrack[] = [
    { value: 'Music/Theme', label: t('music.defaultTheme') },
    { value: 'Music/Rock/Rockfast', label: t('music.xtremeTheme') },
  ];
  const seen = new Set(tracks.map((track) => track.value));

  for (const track of game?.modMenuMusic() ?? []) {
    if (seen.has(track.id)) continue;
    seen.add(track.id);
    tracks.push({ value: track.id, label: `${track.title} (${track.mod})` });
  }

  return tracks;
}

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
 * Tracks that the shuffle option is allowed to pick.
 *
 * An empty or invalid filter means every available track is eligible, so new
 * tracks added by a mod keep working until the player explicitly narrows the
 * list.
 *
 * @param game Game whose mods are read.
 * @returns Track values eligible for shuffle.
 */
export function shuffleMenuTracks(game?: Game): string[] {
  const tracks = menuMusicTracks(game).map((track) => track.value);
  const raw = String(settings.get('menuMusicShuffleTracks') || '');
  let parsed: unknown;

  if (raw.length === 0) return tracks;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return tracks;
  }

  if (!Array.isArray(parsed)) return tracks;

  const allowed = new Set(parsed.filter((value): value is string => typeof value === 'string'));

  return tracks.filter((track) => allowed.has(track));
}

/**
 * Resolves the main menu track, picking a random one when shuffle is enabled.
 *
 * @returns The audio manifest key of the track to play.
 */
export function menuMusicTrack(game?: Game): string {
  const tracks = menuMusicTracks(game);
  const fallback = tracks[0]?.value ?? 'Music/Theme';
  const selected = String(settings.get('menuMusic') || fallback);
  const known = tracks.some((track) => track.value === selected) ? selected : fallback;

  if (!settings.get('menuMusicShuffle')) return known;

  const pool = shuffleMenuTracks(game);

  if (pool.length === 0) return known;

  const index = Math.floor(Math.random() * pool.length);

  return pool[index] ?? fallback;
}

/**
 * Starts the main menu music, honouring the shuffle option.
 *
 * @param game Game whose audio manifest is searched.
 * @returns Resolves once playback has been requested.
 */
export async function playMenuMusic(game: Game): Promise<void> {
  await playMusic(game, menuMusicTrack(game));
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
    const modTrack = name.startsWith('mod:')
      ? game.modMenuMusic().find((track) => track.id === name)
      : undefined;
    const key = modTrack?.id ?? (await findAudioKey(game, name));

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

    const url = await loadMediaBytes(
      `audio:${key}`,
      modTrack?.mime ?? 'audio/ogg',
      () => (modTrack === undefined ? game.audio(key) : Promise.resolve(modTrack.data)),
      { key },
    );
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
