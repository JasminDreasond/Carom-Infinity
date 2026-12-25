/**
 * The sounds the client plays, as opposed to the ones the game does.
 *
 * A game sound is a document of the dump (`Game#audio()`); these are the few
 * files that belong to the client itself, live in `src/audio/` and are
 * committed with it.
 *
 * ## Why the sound is fetched first
 *
 * `new Audio('/assets/error.wav')` only works while the page is served over
 * `http(s)`, which is what `npm run dev` does. The desktop window serves the
 * same bundle from a custom protocol (`tauri://`), and the media stack of the
 * webview cannot open one: the element fails, and GStreamer complains about
 * every plugin it could not build a pipeline with. Reading the file ourselves
 * and handing the element a `blob:` URL is the one form both of them take.
 *
 * @module web/ui/sound
 */

import TinyUserActivationDetector from 'tiny-essentials/libs/utils/TinyUserActivationDetector.js';

import { isTauri } from '#web/utils/environment.js';
import { getMediaUrl, loadMediaBlob, releaseMedia } from '#web/utils/media-cache.js';
import { settings, soundVolume } from '#web/utils/settings.js';

import errorSound from '../../audio/344687__korground__error-sound.wav';

/** How loud the client is, from `0` to `1`. */
const VOLUME = 0.5;

/** Waits for the first gesture of a browser tab before playing. */
const activation = new TinyUserActivationDetector();

/**
 * Whether the platform can play a sound.
 *
 * `undefined` until the platform says something, which is the only moment the
 * media stack is worth starting.
 */
let enabled: boolean | undefined;

/**
 * Reads a sound into a URL the media element can open.
 *
 * @param source URL of the sound, as the bundler wrote it.
 * @returns The `blob:` URL and the callback that releases it.
 * @throws {Error} When the file cannot be read.
 */
async function load(source: string): Promise<{ url: string; release: () => void }> {
  const key = `sound:${source}`;
  await loadMediaBlob(key, async () => {
    const response = await fetch(source);

    if (!response.ok) throw new Error(`${source}: ${response.status}`);

    return response.blob();
  });

  return { url: getMediaUrl(key) ?? '', release: () => releaseMedia(key) };
}

/**
 * Plays a sound right now, without waiting for a user gesture.
 *
 * @param source URL of the sound.
 * @returns Resolves once the sound was handed to the output.
 */
async function playNow(source: string): Promise<void> {
  const volume = soundVolume(settings.values);

  if (volume <= 0) return;

  const { url, release } = await load(source);
  const audio = new Audio(url);

  audio.volume = VOLUME * volume;

  audio.addEventListener('ended', release, { once: true });

  try {
    await audio.play();
    enabled = true;
  } catch (error) {
    release();

    // A policy block is about this page load, not about the machine: the
    // player has not clicked anything yet, and the next sound may play.
    if (error instanceof DOMException && error.name === 'NotAllowedError') throw error;

    enabled = false;

    // The console is the only place that can say *why* the client is silent:
    // the page itself only sees a rejected promise.
    // eslint-disable-next-line no-console
    console.warn('[carom] no sound from this client:', error);

    throw error;
  }
}

/**
 * Plays a sound once.
 *
 * In a browser tab the autoplay policy only allows playback after a user
 * gesture, so the sound waits for the first interaction instead of being
 * rejected. The desktop window has no such restriction.
 *
 * @param source URL of the sound.
 * @returns Resolves once the sound was handed to the output.
 */
export async function play(source: string): Promise<void> {
  if (enabled === false) return;

  if (typeof Audio === 'undefined') {
    enabled = false;
    return;
  }

  const needsActivation =
    !isTauri() && typeof navigator !== 'undefined' && 'userActivation' in navigator;

  if (needsActivation) {
    await new Promise<void>((resolve, reject) => {
      activation.whenReady(() => {
        void playNow(source).then(resolve).catch(reject);
      });
    });
    return;
  }

  await playNow(source);
}

/**
 * Plays the sound of a window that has nothing to show.
 *
 * @returns Resolves once the sound was handed to the output, or was refused.
 */
export async function playError(): Promise<void> {
  await play(errorSound).catch(() => {
    // A silent client is a client, and the panel says the same thing.
  });
}
