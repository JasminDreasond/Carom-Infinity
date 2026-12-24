/**
 * The main menu, shown once the loading screen fades out.
 *
 * The art comes from the dump: `Interface/Main Menu` carries the frame, the
 * ship and the pad, while `Interface/Main Menu Background` is the space layer
 * behind it. The buttons are real `<button>` elements so they can be reached
 * by keyboard and by the game's own cursor.
 *
 * @module web/ui/main-menu
 */

import type { Game } from '#api/Game.js';

import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { spriteUrl } from '#web/utils/sprites.js';

/** The actions the menu exposes. */
export type MenuAction = 'play' | 'ship' | 'ball' | 'multiplayer' | 'options' | 'exit';

/** Entry of the main menu, in the order they are drawn. */
const ITEMS: ReadonlyArray<{ action: MenuAction; label: string }> = [
  { action: 'play', label: 'Play Game' },
  { action: 'ship', label: 'Select Ship' },
  { action: 'ball', label: 'Select Ball' },
  { action: 'multiplayer', label: 'Mouse Party™' },
  { action: 'options', label: 'Options' },
  { action: 'exit', label: 'Exit' },
];

/** What the main menu is allowed to do when an item is activated. */
export interface MainMenuHandlers {
  /** Called when the player activates an item. */
  onAction?: (action: MenuAction) => void;
}

/**
 * Mounts the main menu over the page.
 *
 * @param game Game whose dump holds the menu art.
 * @param handlers Optional callbacks for the menu actions.
 * @returns The menu element.
 */
export async function showMainMenu(
  game: Game,
  handlers: MainMenuHandlers = {},
): Promise<HTMLElement> {
  const [backgroundUrl, frameUrl] = await Promise.all([
    spriteUrl(game, 'Interface/Main Menu Background'),
    spriteUrl(game, 'Interface/Main Menu'),
  ]);

  const menu = document.createElement('div');
  const stage = document.createElement('div');
  const background = document.createElement('img');
  const frame = document.createElement('img');
  const nav = document.createElement('nav');
  const actions = document.createElement('div');
  const version = document.createElement('p');

  menu.className = 'menu';
  stage.className = 'menu__stage';
  background.className = 'menu__background';
  background.alt = '';
  background.draggable = false;
  if (backgroundUrl !== undefined) background.src = backgroundUrl;

  frame.className = 'menu__frame';
  frame.alt = 'Ricochet Infinity';
  frame.draggable = false;
  if (frameUrl !== undefined) frame.src = frameUrl;

  nav.className = 'menu__nav';
  nav.setAttribute('aria-label', 'Main menu');

  // A tab has no window to close: Exit only makes sense in the desktop app.
  const items = isTauri() ? ITEMS : ITEMS.filter(({ action }) => action !== 'exit');

  for (const { action, label } of items) {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = 'menu__item';
    button.dataset.action = action;
    button.textContent = label;
    button.addEventListener('click', () => {
      logLoad(`menu: ${action}`);
      handlers.onAction?.(action);
      menu.dispatchEvent(new CustomEvent('carom:menu', { detail: { action }, bubbles: true }));
    });
    actions.append(button);
  }

  nav.append(actions);

  version.className = 'menu__version';
  version.textContent = `Version ${__APP_VERSION__} - Relaunched`;

  stage.append(background, frame, nav, version);
  menu.append(stage);
  document.body.append(menu);

  // Focus the first item so the menu works with the keyboard right away.
  nav.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });

  return menu;
}
