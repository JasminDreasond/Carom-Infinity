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

/** Installed scrollbar instance, if any. */
let scrollbar: TinyScrollbar | undefined;

/**
 * Installs the Tauri scrollbar overlay.
 *
 * @returns Nothing.
 */
export function installGameScrollbars(): void {
  if (scrollbar !== undefined) return;

  document.documentElement.classList.add('tauri-scrollbars');

  scrollbar = new TinyScrollbar({
    width: 12,
    height: 12,
    minThumb: 32,
    thumbThickness: 8,
    trackThickness: 8,
    trackInset: 2,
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
