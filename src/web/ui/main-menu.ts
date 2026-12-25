/**
 * The main menu, shown once the loading screen fades out.
 *
 * The art comes from the dump: `Interface/Main Menu` carries the frame, the
 * ship and the pad, while `Interface/Main Menu Background` is the space layer
 * behind it. The buttons are real `<button>` elements so they can be reached
 * by keyboard and by the game's own cursor.
 *
 * The frame is also the game's "My Stuff" screen: the top grid holds the
 * ships and the ring around the wheel holds the balls. Both are selectable
 * right here, on top of the list picker of `selectable-menu.ts`.
 *
 * @module web/ui/main-menu
 */

import type { Game } from '#api/Game.js';

import {
  SELECTABLE_EVENT,
  type SelectableEventDetail,
  type SelectableKind,
} from '#web/ui/selectable-menu.js';
import { isTauri } from '#web/utils/environment.js';
import { logLoad } from '#web/utils/log.js';
import { findSpriteKey, spriteFrameInfo, spriteUrl, spriteUrlByKey } from '#web/utils/sprites.js';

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

/** Size of the frame the overlay coordinates are expressed in. */
const FRAME_WIDTH = 800;
const FRAME_HEIGHT = 600;

/** How many ship sockets the frame draws in its top grid. */
const SHIP_GRID_SLOTS = 24;

/** One selectable ship or ball. */
interface MenuOption {
  readonly name: string;
  readonly path: string;
  readonly unlocked: boolean;
  readonly experience: number;
  readonly starter?: boolean;
}

/** What the main menu is allowed to do when an item is activated. */
export interface MainMenuHandlers {
  /** Called when the player activates an item. */
  onAction?: (action: MenuAction) => void;
}

/** Places an element in the 800x600 coordinate space of the frame. */
function place(element: HTMLElement, x: number, y: number, width: number, height: number): void {
  element.style.left = `${(x / FRAME_WIDTH) * 100}%`;
  element.style.top = `${(y / FRAME_HEIGHT) * 100}%`;
  element.style.width = `${(width / FRAME_WIDTH) * 100}%`;
  element.style.height = `${(height / FRAME_HEIGHT) * 100}%`;
}

/** Centres an element on a point of the 800x600 frame. */
function center(element: HTMLElement, x: number, y: number): void {
  element.style.left = `${(x / FRAME_WIDTH) * 100}%`;
  element.style.top = `${(y / FRAME_HEIGHT) * 100}%`;
}

/** Builds one decorative image the menu draws over the frame. */
async function decoration(
  game: Game,
  image: { image: string; position: { x: number; y: number } },
): Promise<HTMLImageElement | undefined> {
  const url = await spriteUrl(game, image.image);

  if (url === undefined) return undefined;

  const element = document.createElement('img');

  element.className = 'menu__decoration';
  element.alt = '';
  element.draggable = false;
  element.src = url;
  element.style.left = `${(image.position.x / FRAME_WIDTH) * 100}%`;
  element.style.top = `${(image.position.y / FRAME_HEIGHT) * 100}%`;

  try {
    await element.decode();
    element.style.width = `${(element.naturalWidth / FRAME_WIDTH) * 100}%`;
    element.style.height = `${(element.naturalHeight / FRAME_HEIGHT) * 100}%`;
  } catch {
    // Keep the natural size when the browser cannot decode the image.
  }

  return element;
}

/** Builds the first frame of a ball sequence as a CSS sprite. */
async function ballIcon(game: Game, option: MenuOption): Promise<HTMLElement | undefined> {
  const [url, info] = await Promise.all([
    spriteUrl(game, option.path),
    spriteFrameInfo(game, option.path),
  ]);

  if (url === undefined) return undefined;

  const icon = document.createElement('span');

  icon.className = 'menu__ball';
  icon.style.backgroundImage = `url("${url}")`;
  icon.style.backgroundSize = `${info.frames * 100}% 100%`;

  return icon;
}

/** Builds the ship icon shown in the grid, when the dump has one. */
async function shipIcon(game: Game, option: MenuOption): Promise<HTMLElement | undefined> {
  const key =
    (await findSpriteKey(game, `Player Ship/Main Menu Ships/Icon ${option.name}`)) ?? option.path;
  const url = await spriteUrlByKey(game, key);

  if (url === undefined) return undefined;

  const image = document.createElement('img');

  image.src = url;
  image.alt = '';
  image.draggable = false;

  return image;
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
  const [backgroundUrl, frameUrl, selectables, layout, overlay] = await Promise.all([
    spriteUrl(game, 'Interface/Main Menu Background'),
    spriteUrl(game, 'Interface/Main Menu'),
    game.selectables(),
    game.myStuff(),
    game.mainMenu(),
  ]);

  const options: Record<SelectableKind, readonly MenuOption[]> = {
    ship: selectables.ships.options as MenuOption[],
    ball: selectables.balls.options as MenuOption[],
  };
  const selected: Record<SelectableKind, string> = {
    ship: selectables.ships.current,
    ball: selectables.balls.current,
  };

  const menu = document.createElement('div');
  const stage = document.createElement('div');
  const background = document.createElement('img');
  const frame = document.createElement('img');
  const selection = document.createElement('div');
  const ships = document.createElement('div');
  const balls = document.createElement('div');
  const shipPreview = document.createElement('div');
  const shipImage = document.createElement('img');
  const ballPreview = document.createElement('div');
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

  selection.className = 'menu__selection';
  ships.className = 'menu__ships';
  balls.className = 'menu__balls';

  shipPreview.className = 'menu__preview menu__preview--ship';
  if (layout.ship !== undefined) center(shipPreview, layout.ship.x - 0.15, layout.ship.y);
  shipImage.alt = '';
  shipImage.draggable = false;
  shipPreview.append(shipImage);

  ballPreview.className = 'menu__preview menu__preview--ball';
  if (layout.ball !== undefined) center(ballPreview, layout.ball.x - 0.15, layout.ball.y);

  const slots: Array<{ kind: SelectableKind; option: MenuOption; button: HTMLButtonElement }> = [];
  const shipCache = new Map<string, string | undefined>();
  const ballCache = new Map<string, { url: string; frames: number } | undefined>();

  /** Updates the preview and the highlighted slot of one list. */
  async function applySelection(kind: SelectableKind, path: string): Promise<void> {
    selected[kind] = path;

    for (const slot of slots) {
      if (slot.kind !== kind) continue;

      const active = slot.option.path === path;

      slot.button.classList.toggle('menu__slot--selected', active);
      slot.button.setAttribute('aria-pressed', String(active));
    }

    const option = options[kind].find((candidate) => candidate.path === path);

    if (option === undefined) return;

    if (kind === 'ship') {
      if (!shipCache.has(option.path)) {
        const key =
          (await findSpriteKey(game, `Player Ship/Main Menu Ships/Big ${option.name}`)) ??
          option.path;

        shipCache.set(option.path, await spriteUrlByKey(game, key));
      }

      const url = shipCache.get(option.path);

      if (url !== undefined && selected.ship === option.path) shipImage.src = url;
      return;
    }

    if (!ballCache.has(option.path)) {
      const [url, info] = await Promise.all([
        spriteUrl(game, option.path),
        spriteFrameInfo(game, option.path),
      ]);

      ballCache.set(option.path, url === undefined ? undefined : { url, frames: info.frames });
    }

    const entry = ballCache.get(option.path);

    if (entry !== undefined && selected.ball === option.path) {
      ballPreview.style.backgroundImage = `url("${entry.url}")`;
      ballPreview.style.backgroundSize = `${entry.frames * 100}% 100%`;
    }
  }

  /** Persists a pick and refreshes the menu. */
  async function pick(kind: SelectableKind, option: MenuOption): Promise<void> {
    if (!option.unlocked) return;

    try {
      const picked = await game.select(kind, option.path);

      if (picked === undefined) return;

      logLoad(`menu: ${kind} = ${picked.path}`);
      await applySelection(kind, picked.path);
      window.dispatchEvent(
        new CustomEvent<SelectableEventDetail>(SELECTABLE_EVENT, {
          detail: { kind, path: picked.path },
        }),
      );
    } catch (cause) {
      logLoad(`menu: could not select ${kind}`, cause);
    }
  }

  /** Creates one selectable slot on the frame. */
  function createSlot(
    kind: SelectableKind,
    option: MenuOption,
    slot: { position: { x: number; y: number }; size: { x: number; y: number } },
    icon: HTMLElement | undefined,
  ): HTMLButtonElement {
    const button = document.createElement('button');

    button.type = 'button';
    button.className = `menu__slot menu__slot--${kind}`;
    button.disabled = !option.unlocked;
    button.title = option.unlocked
      ? option.name
      : Number.isFinite(option.experience)
        ? `${option.name} — Locked (${option.experience} XP)`
        : `${option.name} — Locked`;
    button.setAttribute('aria-label', option.unlocked ? option.name : `${option.name} (locked)`);
    if (!option.unlocked) button.classList.add('menu__slot--locked');
    if (icon !== undefined) button.append(icon);
    place(button, slot.position.x, slot.position.y, slot.size.x, slot.size.y);
    button.addEventListener('click', () => {
      void pick(kind, option);
    });
    slots.push({ kind, option, button });

    return button;
  }

  const [shipIcons, ballIcons, decorations] = await Promise.all([
    Promise.all(options.ship.map((option) => shipIcon(game, option))),
    Promise.all(options.ball.map((option) => ballIcon(game, option))),
    Promise.all(overlay.images.map((image) => decoration(game, image))),
  ]);

  for (const image of decorations) {
    if (image !== undefined) selection.append(image);
  }

  options.ship.slice(0, SHIP_GRID_SLOTS).forEach((option, index) => {
    const slot = layout.ships[index];

    if (slot === undefined) return;

    ships.append(createSlot('ship', option, slot, shipIcons[index]));
  });

  options.ball.forEach((option, index) => {
    const slot = layout.balls[index];

    if (slot === undefined) return;

    balls.append(createSlot('ball', option, slot, ballIcons[index]));
  });

  const onSelectable = (event: Event): void => {
    const detail = (event as CustomEvent<SelectableEventDetail>).detail;

    if (detail === undefined) return;
    if (detail.kind !== 'ship' && detail.kind !== 'ball') return;

    void applySelection(detail.kind, detail.path);
  };

  window.addEventListener(SELECTABLE_EVENT, onSelectable);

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

  selection.append(ballPreview, shipPreview, ships, balls);
  stage.append(background, frame, selection, nav, version);
  menu.append(stage);
  document.body.append(menu);

  await Promise.all([applySelection('ship', selected.ship), applySelection('ball', selected.ball)]);

  // Focus the first item so the menu works with the keyboard right away.
  nav.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });

  return menu;
}
