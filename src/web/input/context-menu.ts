/**
 * The right mouse button.
 *
 * A game has no browser menu, so the context menu is taken away from the page
 * and given to the board: a right click on the canvas becomes an event the
 * game can listen to, and a right click anywhere else does nothing at all.
 *
 * The one exception is a field. The menu of an `<input>` is how a player
 * copies and pastes, and no game gets to break that, so anything the stylesheet
 * marks as selectable keeps the menu it was born with.
 *
 * ```ts
 * const stop = installContextMenu(canvas);
 *
 * canvas.addEventListener(CONTEXT_MENU, (event) => {
 *   console.log(event.detail.x, event.detail.y);
 * });
 * ```
 *
 * @module web/input/context-menu
 */

/**
 * Event the board fires for a right click, once the browser one is gone.
 *
 * @type {string}
 */
export const CONTEXT_MENU = 'carom:contextmenu';

/**
 * What keeps the menu of the browser.
 *
 * The same list the stylesheet uses to give the text selection back
 * (`sass/_base.scss`): a field the player can type in is a field they can
 * paste into.
 *
 * @type {string}
 */
export const SELECTABLE = 'input, textarea, [contenteditable="true"], .selectable';

/**
 * A right click, in the coordinates of the board.
 */
export interface ContextMenuDetail {
  /** Horizontal position, in board pixels. */
  readonly x: number;
  /** Vertical position, in board pixels. */
  readonly y: number;
  /** Button that was pressed. */
  readonly button: number;
  /** Whether the shift key was down. */
  readonly shiftKey: boolean;
  /** Whether the control key was down. */
  readonly ctrlKey: boolean;
  /** Whether the alt key was down. */
  readonly altKey: boolean;
  /** Whether the meta key was down. */
  readonly metaKey: boolean;
  /** The click, for anything this does not carry. */
  readonly originalEvent: MouseEvent;
}

/** What the board receives. */
export type ContextMenuEvent = CustomEvent<ContextMenuDetail>;

/**
 * Whether an element keeps the menu of the browser.
 *
 * @param target Element the click landed on, if any.
 * @returns `true` for a field, and for anything marked `.selectable`.
 */
export function isSelectable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(SELECTABLE) !== null;
}

/**
 * Where a pointer event happened, in the coordinates of the board.
 *
 * The canvas is almost never displayed at its natural size, so the position is
 * scaled back: a click on the last pixel of the board is `width`, whatever the
 * CSS did to it.
 *
 * @param canvas Canvas the game is drawn on.
 * @param event The pointer event to read.
 * @returns The position, in board pixels.
 */
export function boardPosition(
  canvas: HTMLCanvasElement,
  event: Pick<MouseEvent, 'clientX' | 'clientY'>,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width === 0 ? 1 : canvas.width / rect.width;
  const scaleY = rect.height === 0 ? 1 : canvas.height / rect.height;

  return {
    x: Math.round((event.clientX - rect.left) * scaleX),
    y: Math.round((event.clientY - rect.top) * scaleY),
  };
}

/**
 * Gives the right mouse button to the board.
 *
 * @param canvas Canvas the game is drawn on.
 * @returns A function that gives the button back, for a test to clean up.
 */
export function installContextMenu(canvas: HTMLCanvasElement): () => void {
  /**
   * @param {MouseEvent} event The right click.
   * @returns {void}
   */
  const onContextMenu = (event: MouseEvent): void => {
    if (isSelectable(event.target)) return;

    // The page is the game: no menu, not even around the board.
    event.preventDefault();

    if (event.target !== canvas) return;

    const detail: ContextMenuDetail = {
      ...boardPosition(canvas, event),
      button: event.button,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      originalEvent: event,
    };

    canvas.dispatchEvent(new CustomEvent<ContextMenuDetail>(CONTEXT_MENU, { detail }));
  };

  document.addEventListener('contextmenu', onContextMenu);

  return () => document.removeEventListener('contextmenu', onContextMenu);
}
