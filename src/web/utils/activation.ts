/**
 * Browser user-activation gate.
 *
 * Browsers refuse to start audio (and a few other APIs) before the visitor
 * interacts with the page. `TinyUserActivationDetector` owns that check, but
 * only the browser has the restriction: the desktop window is always allowed
 * to play audio and must never wait for a gesture.
 *
 * Every audio entry point goes through this module so the detector is created
 * once, only in browser mode, and never leaks into the Tauri build path.
 *
 * @module web/utils/activation
 */

import type TinyUserActivationDetector from 'tiny-essentials/libs/utils/TinyUserActivationDetector.js';

import { isTauri } from '#web/utils/environment.js';

/** Detector shared by every audio request, created lazily in a browser. */
let detector: TinyUserActivationDetector | undefined;

/** In-flight dynamic import, so two sounds do not race the chunk. */
let loading: Promise<TinyUserActivationDetector | undefined> | undefined;

/**
 * Whether the browser user-activation rules apply to this runtime.
 *
 * The desktop window is never gated by autoplay rules, so it does not even
 * load the detector.
 *
 * @returns `true` inside a browser tab, `false` inside Tauri.
 */
export function isBrowserMode(): boolean {
  return !isTauri();
}

/**
 * Whether the visitor has already interacted with the page.
 *
 * Tauri has no activation restriction, so it always reports `true` there.
 *
 * @returns `true` when audio and other restricted APIs may start.
 */
export function hasUserActivation(): boolean {
  if (!isBrowserMode()) return true;
  if (typeof navigator === 'undefined') return true;

  return navigator.userActivation?.hasBeenActive === true;
}

/**
 * Returns the shared detector, loading it only in browser mode.
 *
 * @returns The detector, or `undefined` when the browser has no
 *   `navigator.userActivation` (old browsers keep the old immediate path).
 */
async function getDetector(): Promise<TinyUserActivationDetector | undefined> {
  if (!isBrowserMode()) return undefined;
  if (typeof navigator === 'undefined' || !('userActivation' in navigator)) return undefined;
  if (detector !== undefined) return detector;

  loading ??= import('tiny-essentials/libs/utils/TinyUserActivationDetector.js').then(
    ({ default: Detector }) => {
      detector ??= new Detector();

      return detector;
    },
  );

  return loading;
}

/**
 * Resolves once the visitor has interacted with the browser page.
 *
 * In Tauri this resolves immediately. In a browser it waits for
 * `TinyUserActivationDetector` so `audio.play()` is not rejected by the
 * autoplay policy.
 *
 * @returns Resolves when playback is allowed.
 */
export async function whenUserActivated(): Promise<void> {
  if (!isBrowserMode()) return;

  const current = await getDetector();

  if (current === undefined) return;
  if (current.unlocked || hasUserActivation()) {
    current.unlock();
    return;
  }

  await new Promise<void>((resolve) => {
    current.whenReady(resolve);
  });
}
