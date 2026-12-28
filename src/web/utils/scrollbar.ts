/**
 * Custom scrollbar for the desktop window.
 *
 * WebKitGTK (and WebView2 in some configurations) paints the native scrollbar
 * with the operating system cursor no matter what the page declares, so the
 * game's pointer is lost as soon as it reaches the edge of a scrollable area.
 * In Tauri the native scrollbar is hidden and this module draws a small fixed
 * thumb over the same edge, which keeps the game cursor and still supports
 * dragging and the mouse wheel.
 *
 * The browser build keeps the native scrollbar and never imports this module's
 * runtime work: `installGameScrollbars()` is a no-op outside Tauri.
 *
 * @module web/utils/scrollbar
 */

import { isTauri } from '#web/utils/environment.js';

/** Width of the custom scrollbar in CSS pixels. */
const TRACK_WIDTH = 12;

/** Smallest height of the thumb in CSS pixels. */
const MIN_THUMB = 32;

/**
 * Installs the Tauri scrollbar overlay.
 *
 * @returns Nothing.
 */
export function installGameScrollbars(): void {
  if (!isTauri() || typeof document === 'undefined') return;

  document.documentElement.classList.add('tauri-scrollbars');

  const track = document.createElement('div');
  const thumb = document.createElement('div');

  track.className = 'game-scrollbar';
  track.hidden = true;
  thumb.className = 'game-scrollbar__thumb';
  track.append(thumb);
  document.body.append(track);

  let active: HTMLElement | undefined;
  let dragging = false;
  let dragStartY = 0;
  let dragStartScroll = 0;
  let showFrame = 0;

  const isScrollable = (element: HTMLElement): boolean => {
    if (element.scrollHeight <= element.clientHeight + 1) return false;

    const overflow = getComputedStyle(element).overflowY;

    return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay';
  };

  const findScrollable = (target: EventTarget | null): HTMLElement | undefined => {
    let element: Element | null = target instanceof Element ? target : null;

    while (element instanceof HTMLElement) {
      if (isScrollable(element)) return element;
      element = element.parentElement;
    }

    const scrolling = document.scrollingElement;

    return scrolling instanceof HTMLElement && scrolling.scrollHeight > scrolling.clientHeight + 1
      ? scrolling
      : undefined;
  };

  const update = (): void => {
    if (active === undefined || !active.isConnected) {
      track.hidden = true;
      return;
    }

    if (active.scrollHeight <= active.clientHeight + 1) {
      track.hidden = true;
      return;
    }

    const rect = active.getBoundingClientRect();
    const height = Math.max(0, rect.height);
    const ratio = active.clientHeight / Math.max(active.scrollHeight, 1);
    const thumbHeight = Math.max(MIN_THUMB, height * ratio);
    const maxScroll = Math.max(1, active.scrollHeight - active.clientHeight);
    const maxThumb = Math.max(1, height - thumbHeight);
    const thumbTop = (active.scrollTop / maxScroll) * maxThumb;

    track.hidden = false;
    track.style.left = `${rect.right - TRACK_WIDTH}px`;
    track.style.top = `${rect.top}px`;
    track.style.height = `${height}px`;
    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translateY(${thumbTop}px)`;

    if (!track.classList.contains('is-visible')) {
      window.cancelAnimationFrame(showFrame);
      showFrame = window.requestAnimationFrame(() => track.classList.add('is-visible'));
    }
  };

  const onScroll = (event: Event): void => {
    const target = event.target;
    const element = target === document || target === window ? document.scrollingElement : target;

    // Only refresh a scrollbar that is already active (pointer over the
    // scrollable area or dragging its thumb). A background animation — the
    // credits auto-scroll is the common one — must not make the scrollbar
    // appear or steal focus while the player is interacting with something
    // else.
    if (!(element instanceof HTMLElement) || active !== element) return;
    if (element.scrollHeight <= element.clientHeight + 1) return;

    update();
  };

  const hide = (): void => {
    if (dragging) return;

    window.cancelAnimationFrame(showFrame);
    active = undefined;
    track.classList.remove('is-visible');
    track.hidden = true;
  };

  document.addEventListener(
    'pointermove',
    (event) => {
      if (dragging) return;

      const target = event.target;

      if (target instanceof Node && track.contains(target)) return;

      const next = findScrollable(target);

      if (next === undefined) {
        hide();
        return;
      }

      active = next;
      update();
    },
    true,
  );

  // Capture scroll events from every element: programmatic scrolls
  // (`scrollTop =`, `scrollTo()`, `scrollIntoView()`, credits animation, …)
  // must move the thumb even when the pointer never moved.
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', update);
  window.addEventListener('blur', hide);
  document.addEventListener('pointerleave', hide);
  document.addEventListener('mouseleave', hide);
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('pointerout', (event) => {
    if (event.relatedTarget === null) hide();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide();
  });
  window.addEventListener('pagehide', hide);

  // Minimizing a Tauri window does not always emit `visibilitychange` on
  // every platform, so listen to the native window events as well.
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
    const appWindow = getCurrentWindow();

    void appWindow.onResized(() => {
      void appWindow.isMinimized().then((minimized) => {
        if (minimized) hide();
        else update();
      });
    });

    void appWindow.onFocusChanged(({ payload: focused }: { payload: boolean }) => {
      if (!focused) hide();
    });
  });

  thumb.addEventListener('pointerdown', (event) => {
    if (active === undefined) return;

    event.preventDefault();
    dragging = true;
    dragStartY = event.clientY;
    dragStartScroll = active.scrollTop;
    thumb.setPointerCapture(event.pointerId);
  });

  thumb.addEventListener('pointermove', (event) => {
    if (!dragging || active === undefined) return;

    const rect = track.getBoundingClientRect();
    const thumbHeight = thumb.getBoundingClientRect().height;
    const maxThumb = Math.max(1, rect.height - thumbHeight);
    const maxScroll = Math.max(0, active.scrollHeight - active.clientHeight);
    const delta = event.clientY - dragStartY;

    active.scrollTop = dragStartScroll + (delta / maxThumb) * maxScroll;
  });

  const stopDragging = (): void => {
    dragging = false;
  };

  thumb.addEventListener('pointerup', stopDragging);
  thumb.addEventListener('pointercancel', stopDragging);

  track.addEventListener(
    'wheel',
    (event) => {
      if (active === undefined) return;

      event.preventDefault();
      active.scrollTop += event.deltaY;
    },
    { passive: false },
  );
}
