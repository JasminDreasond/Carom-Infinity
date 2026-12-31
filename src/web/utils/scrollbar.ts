/**
 * Custom scrollbar for the desktop window.
 *
 * WebKitGTK (and WebView2 in some configurations) paints the native scrollbar
 * with the operating system cursor no matter what the page declares, so the
 * game's pointer is lost as soon as it reaches the edge of a scrollable area.
 * In Tauri the native scrollbar is hidden and TinyScrollbar draws the overlay
 * instead, keeping the game cursor while preserving wheel, keyboard, touch and
 * drag scrolling.
 *
 * The browser build keeps the native scrollbar and never imports this module's
 * runtime work: `installGameScrollbars()` is a no-op outside Tauri.
 *
 * @module web/utils/scrollbar
 */

import TinyScrollbar from 'tiny-essentials/libs/html/scroll/TinyScrollbar';

import { isTauri } from '#web/utils/environment.js';

/** Width of the custom scrollbar in CSS pixels. */
const TRACK_WIDTH = 12;

/** Smallest height of the thumb in CSS pixels. */
const MIN_THUMB = 32;

/** Visible thickness of the thumb/rail inside the 12px interaction area. */
const THICKNESS = 8;

/** Space between the scrollbar and the edge of the scrollable element. */
const TRACK_INSET = 2;

/** Installed scrollbar instance, if any. */
let scrollbar: TinyScrollbar | undefined;

/**
 * Installs the Tauri scrollbar overlay.
 *
 * @returns Nothing.
 */
export function installGameScrollbars(): void {
  if (!isTauri() || typeof document === 'undefined' || scrollbar !== undefined) return;

  document.documentElement.classList.add('tauri-scrollbars');

  scrollbar = new TinyScrollbar({
    width: TRACK_WIDTH,
    height: TRACK_WIDTH,
    minThumb: MIN_THUMB,
    thumbThickness: THICKNESS,
    trackThickness: THICKNESS,
    trackInset: TRACK_INSET,
    buttons: false,
    zIndex: 10000,
    theme: {
      bar: 'rgba(var(--color-black-rgb), 0.18)',
      track: 'transparent',
      thumb: 'rgba(var(--color-aqua-rgb), 0.55)',
      hover: 'rgba(var(--color-aqua-rgb), 0.78)',
      drag: 'rgba(var(--color-aqua-rgb), 0.9)',
      radius: '999px',
      trackRadius: '999px',
      corner: 'transparent',
      transition: 'background 140ms ease',
    },
  }).mount();
}
