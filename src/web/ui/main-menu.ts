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

import { dumpKeys } from '#web/i18n/dump.js';
import { onLocaleChange, t } from '#web/i18n/index.js';
import {
  SELECTABLE_EVENT,
  type SelectableEventDetail,
  type SelectableKind,
} from '#web/ui/selectable-menu.js';
import { playSelectEffect } from '#web/ui/effect.js';
import { isTauri } from '#web/utils/environment.js';
import { fontVariable } from '#web/utils/fonts.js';
import { logLoad } from '#web/utils/log.js';
import { loadMediaBytes } from '#web/utils/media-cache.js';
import { PROFILE_EVENT } from '#web/utils/profile-events.js';
import {
  createAnimatedSprite,
  findSpriteKey,
  fitSprite,
  paintSprite,
  spriteFrameInfo,
  spriteHotspot,
  spriteSequence,
  spriteUrl,
  spriteUrlByKey,
  type AnimatedSprite,
  type SpriteSequence,
} from '#web/utils/sprites.js';
import { truncate } from '#web/utils/text.js';

/** The actions the menu exposes. */
export type MenuAction = 'play' | 'select' | 'multiplayer' | 'options' | 'exit';

/** Entry of the main menu, in the order they are drawn. */
const ITEMS: ReadonlyArray<{ action: MenuAction; labelKey: string }> = [
  { action: 'play', labelKey: 'menu.play' },
  { action: 'select', labelKey: 'menu.select' },
  { action: 'multiplayer', labelKey: 'menu.multiplayer' },
  { action: 'options', labelKey: 'menu.options' },
  { action: 'exit', labelKey: 'menu.exit' },
];

/** Size of the frame the overlay coordinates are expressed in. */
const FRAME_WIDTH = 800;
const FRAME_HEIGHT = 600;

/** How many ship sockets the frame draws in its top grid. */
const SHIP_GRID_SLOTS = 24;

/** Longest power-up name the tooltip shows before truncating it. */
const SPECIALTY_NAME_LIMIT = 13;

/** One row of the "Ship Specialty" tooltip. */
interface SpecialtyEntry {
  readonly name: string;
  readonly sequence: string;
  count: number;
}

/** One selectable ship or ball. */
interface MenuOption {
  readonly name: string;
  readonly path: string;
  readonly unlocked: boolean;
  readonly experience: number;
  readonly starter?: boolean;
}

/** One positioned element of the moddable main menu. */
interface ModUiBox {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  hidden?: boolean;
  opacity?: number;
  rotate?: number;
  scale?: number;
  id?: string;
  option?: string;
  label?: string;
  title?: string;
  toolTip?: string;
  sizeAutomatically?: boolean;
}

/** Layout overrides accepted from `UI/menu.json`. */
interface ModUiLayout {
  ships?: ModUiBox[];
  balls?: ModUiBox[];
  shipPreview?: ModUiBox;
  ballPreview?: ModUiBox;
  buttons?: Record<string, ModUiBox>;
}

/** One row of the "Ship Specialty" tooltip. */
interface TooltipRow {
  readonly row: HTMLDivElement;
  readonly icon: HTMLSpanElement;
  readonly sprite: HTMLSpanElement;
  readonly label: HTMLSpanElement;
  readonly count: HTMLSpanElement;
  state: { sequence: SpriteSequence; scale: number } | undefined;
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
  image: { image: string; position: { x: number; y: number }; opacity?: number },
): Promise<HTMLImageElement | undefined> {
  const [url, hotspot] = await Promise.all([
    spriteUrl(game, image.image),
    spriteHotspot(game, image.image),
  ]);

  if (url === undefined) return undefined;

  const element = document.createElement('img');

  element.className = 'menu__decoration';
  element.alt = '';
  element.draggable = false;
  element.src = url;
  element.style.left = `${((image.position.x - (hotspot?.x ?? 0)) / FRAME_WIDTH) * 100}%`;
  element.style.top = `${((image.position.y - (hotspot?.y ?? 0)) / FRAME_HEIGHT) * 100}%`;
  if (image.opacity !== undefined) element.style.opacity = String(image.opacity);

  try {
    await element.decode();
    element.style.width = `${(element.naturalWidth / FRAME_WIDTH) * 100}%`;
    element.style.height = `${(element.naturalHeight / FRAME_HEIGHT) * 100}%`;
  } catch {
    // Keep the natural size when the browser cannot decode the image.
  }

  return element;
}

/** Builds the animated sprite sheet of a ball. */
function ballSheet(url: string, frames: number, fps: number): HTMLImageElement {
  const sheet = document.createElement('img');

  sheet.className = 'menu__ball-sheet';
  sheet.src = url;
  sheet.alt = '';
  sheet.draggable = false;
  sheet.style.setProperty('--ball-frames', String(Math.max(1, frames)));
  sheet.style.setProperty('--ball-duration', `${Math.max(1, frames) / Math.max(1, fps)}s`);

  return sheet;
}

/** Builds the animated icon of a ball. */
async function ballIcon(game: Game, option: MenuOption): Promise<HTMLElement | undefined> {
  const [url, info] = await Promise.all([
    spriteUrl(game, option.path),
    spriteFrameInfo(game, option.path),
  ]);

  if (url === undefined) return undefined;

  const icon = document.createElement('span');

  icon.className = 'menu__ball';
  icon.append(ballSheet(url, info.frames, info.fps));

  return icon;
}

/** Resolves the icon URL of a ship in the grid. */
async function shipIconUrl(
  game: Game,
  option: MenuOption,
  fallback?: string,
): Promise<string | undefined> {
  const key =
    (await findSpriteKey(game, `Player Ship/Main Menu Ships/Icon ${option.name}`)) ??
    (fallback === undefined ? undefined : await findSpriteKey(game, fallback)) ??
    option.path;

  return spriteUrlByKey(game, key);
}

/** Builds the ship icon shown in the grid, when the dump has one. */
async function shipIcon(
  game: Game,
  option: MenuOption,
  cleanups: Array<() => void>,
): Promise<HTMLElement | undefined> {
  const key =
    (await findSpriteKey(game, `Player Ship/Main Menu Ships/Icon ${option.name}`)) ?? option.path;
  const [url, sequence] = await Promise.all([spriteUrlByKey(game, key), spriteSequence(game, key)]);

  if (url === undefined) return undefined;

  if (sequence === undefined) {
    const image = document.createElement('img');

    image.src = url;
    image.alt = '';
    image.draggable = false;

    return image;
  }

  const wrapper = document.createElement('span');
  let sprite: AnimatedSprite | undefined;
  let size = '';

  wrapper.className = 'menu__slot-sprite';

  const render = (): void => {
    const rect = wrapper.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);

    if (width < 1 || height < 1) return;

    const next = `${width}x${height}`;

    if (next === size) return;
    size = next;
    sprite?.destroy();
    sprite = createAnimatedSprite({ width, height, className: 'menu__slot-sprite-inner' });
    sprite.set(url, sequence);
    wrapper.replaceChildren(sprite.element);
  };

  const observer = new ResizeObserver(render);
  observer.observe(wrapper);
  cleanups.push(() => {
    observer.disconnect();
    sprite?.destroy();
  });

  return wrapper;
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
  const [selectables, layout, overlay, specialty, modUi] = await Promise.all([
    game.selectables(),
    game.myStuff(),
    game.mainMenu(),
    game.shipSpecialty(),
    game.modUi(),
  ]);
  const modLayout = (modUi.layout ?? {}) as ModUiLayout;
  const frameToPreview =
    layout.frameToPreview ??
    overlay.frameToPreview ??
    specialty.frameToPreview ??
    'Interface/Main Menu';
  const [backgroundUrl, frameUrl] = await Promise.all([
    spriteUrl(game, 'Interface/Main Menu Background'),
    spriteUrl(game, frameToPreview).then(
      (url) =>
        url ??
        (frameToPreview === 'Interface/Main Menu'
          ? undefined
          : spriteUrl(game, 'Interface/Main Menu')),
    ),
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
  const ballPreview = document.createElement('div');
  const nav = document.createElement('nav');
  const actions = document.createElement('div');
  const version = document.createElement('p');
  actions.className = 'menu__actions';

  menu.className = 'menu';
  stage.className = 'menu__stage';

  for (const [property, value] of Object.entries(modUi.variables)) {
    document.documentElement.style.setProperty(property, value);
  }

  const uiFont = fontVariable(modUi.font);

  if (uiFont !== undefined) menu.style.fontFamily = uiFont;

  background.className = 'menu__background';
  background.alt = '';
  background.draggable = false;
  if (modUi.background !== undefined) {
    const asset = modUi.background;

    background.src = await loadMediaBytes(
      'ui:menu-background',
      asset.mime,
      async () => asset.data,
      { path: asset.path },
    );
  } else if (backgroundUrl !== undefined) {
    background.src = backgroundUrl;
  }

  frame.className = 'menu__frame';
  frame.alt = 'Ricochet Infinity'; // Brand name, never translated.
  frame.draggable = false;
  if (modUi.frame !== undefined) {
    const asset = modUi.frame;

    frame.src = await loadMediaBytes('ui:menu-frame', asset.mime, async () => asset.data, {
      path: asset.path,
    });
  } else if (frameUrl !== undefined) {
    frame.src = frameUrl;
  }

  selection.className = 'menu__selection';
  ships.className = 'menu__ships';
  balls.className = 'menu__balls';

  shipPreview.className = 'menu__preview menu__preview--ship';
  if (layout.ship !== undefined) center(shipPreview, layout.ship.x, layout.ship.y);
  const shipOverlayTransform = (): string => {
    const rotate = modLayout.shipPreview?.rotate ?? layout.shipOverlay?.rotate ?? 0;
    const scale = modLayout.shipPreview?.scale ?? layout.shipOverlay?.scale ?? 1;

    return `rotate(${rotate}deg) scale(${scale})`;
  };
  if (layout.shipOverlay !== undefined) {
    shipPreview.style.opacity = String(layout.shipOverlay.opacity);
    shipPreview.style.transform = `translate(-50%, -50%) ${shipOverlayTransform()}`;
    if (layout.shipOverlay.toolTip.length > 0) {
      shipPreview.title = t(dumpKeys.myStuffTooltip('SHIP'), undefined, layout.shipOverlay.toolTip);
    }
  }
  ballPreview.className = 'menu__preview menu__preview--ball';
  if (layout.ball !== undefined) center(ballPreview, layout.ball.x, layout.ball.y);
  if (layout.ballOverlay !== undefined) {
    ballPreview.style.opacity = String(layout.ballOverlay.opacity);
    ballPreview.style.transform = `translate(-50%, -50%) rotate(${modLayout.ballPreview?.rotate ?? layout.ballOverlay.rotate}deg) scale(${modLayout.ballPreview?.scale ?? layout.ballOverlay.scale})`;
    if (layout.ballOverlay.toolTip.length > 0) {
      ballPreview.title = t(dumpKeys.myStuffTooltip('BALL'), undefined, layout.ballOverlay.toolTip);
    }
  }
  const ballPreviewSheet = document.createElement('img');
  ballPreviewSheet.className = 'menu__ball-sheet';
  ballPreviewSheet.alt = '';
  ballPreviewSheet.draggable = false;
  ballPreview.append(ballPreviewSheet);

  const slots: Array<{
    kind: SelectableKind;
    option: MenuOption;
    button: HTMLButtonElement;
    title: string;
    toolTip: string;
    baseOpacity: number;
  }> = [];
  const shipCache = new Map<string, string | undefined>();
  const ballCache = new Map<string, { url: string; frames: number; fps: number } | undefined>();
  let shipAnimation: AnimatedSprite | undefined;
  let shipAnimationUrl: string | undefined;
  let shipAnimationSequence: SpriteSequence | undefined;
  let shipAnimationSize = '';
  const shipIconCleanups: Array<() => void> = [];
  let tooltip: HTMLDivElement;
  let suppressedHover: string | undefined;
  let stopLocale: (() => void) | undefined;

  const renderShipAnimation = (): void => {
    if (shipAnimationUrl === undefined || shipAnimationSequence === undefined) return;

    const rect = shipPreview.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);

    if (width < 1 || height < 1) return;

    const size = `${width}x${height}`;

    if (size === shipAnimationSize) return;
    shipAnimationSize = size;
    shipAnimation?.destroy();
    shipAnimation = createAnimatedSprite({ width, height, className: 'menu__preview-image' });
    shipAnimation.set(shipAnimationUrl, shipAnimationSequence);
    shipPreview.replaceChildren(shipAnimation.element);
  };

  let resizeFrame: number | undefined;
  const shipObserver = new ResizeObserver(() => {
    if (resizeFrame !== undefined) return;

    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = undefined;
      renderShipAnimation();
    });
  });
  shipObserver.observe(shipPreview);

  // The menu is the root screen today, but keep the observer and the shared
  // animation loop clean if it is ever unmounted and mounted again.
  const disconnectObserver = new MutationObserver(() => {
    if (menu.isConnected) return;

    disconnectObserver.disconnect();
    shipObserver.disconnect();

    if (resizeFrame !== undefined) {
      window.cancelAnimationFrame(resizeFrame);
      resizeFrame = undefined;
    }

    shipAnimation?.destroy();
    shipAnimation = undefined;
    window.removeEventListener(PROFILE_EVENT, onProfile);
    stopLocale?.();
    stopLocale = undefined;
    for (const cleanup of shipIconCleanups) cleanup();
    shipIconCleanups.length = 0;
  });
  disconnectObserver.observe(document.body, { childList: true });

  /** Applies the optional `layout.shipPreview` / `layout.ballPreview` overrides. */
  const applyPreviewOverride = (kind: SelectableKind): void => {
    const box = kind === 'ship' ? modLayout.shipPreview : modLayout.ballPreview;
    const element = kind === 'ship' ? shipPreview : ballPreview;

    if (box === undefined) return;

    if (box.hidden !== undefined) element.hidden = box.hidden;
    if (box.opacity !== undefined) element.style.opacity = String(box.opacity);
    if (box.x !== undefined) element.style.left = `${(box.x / FRAME_WIDTH) * 100}%`;
    if (box.y !== undefined) element.style.top = `${(box.y / FRAME_HEIGHT) * 100}%`;
    if (box.width !== undefined) element.style.width = `${(box.width / FRAME_WIDTH) * 100}%`;
    if (box.height !== undefined) element.style.height = `${(box.height / FRAME_HEIGHT) * 100}%`;

    const baseRotate =
      kind === 'ship' ? (layout.shipOverlay?.rotate ?? 0) : (layout.ballOverlay?.rotate ?? 0);
    const baseScale =
      kind === 'ship' ? (layout.shipOverlay?.scale ?? 1) : (layout.ballOverlay?.scale ?? 1);

    element.style.transform = `translate(-50%, -50%) rotate(${box.rotate ?? baseRotate}deg) scale(${box.scale ?? baseScale})`;
  };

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
          (layout.shipOverlay?.sequence === undefined
            ? undefined
            : await findSpriteKey(game, layout.shipOverlay.sequence)) ??
          (specialty.hoverSequence === undefined
            ? undefined
            : await findSpriteKey(game, specialty.hoverSequence)) ??
          option.path;

        shipCache.set(option.path, await spriteUrlByKey(game, key));
      }

      const url = shipCache.get(option.path);
      const shipKey =
        (await findSpriteKey(game, `Player Ship/Main Menu Ships/Big ${option.name}`)) ??
        (layout.shipOverlay?.sequence === undefined
          ? undefined
          : await findSpriteKey(game, layout.shipOverlay.sequence)) ??
        (specialty.hoverSequence === undefined
          ? undefined
          : await findSpriteKey(game, specialty.hoverSequence)) ??
        option.path;
      const sequence = await spriteSequence(game, shipKey);
      const frame = sequence?.frames[0];

      if (
        url !== undefined &&
        sequence !== undefined &&
        frame !== undefined &&
        layout.ship !== undefined &&
        selected.ship === option.path
      ) {
        shipAnimationUrl = url;
        shipAnimationSequence = sequence;
        shipAnimationSize = '';
        shipPreview.style.width = `${(frame.width / FRAME_WIDTH) * 100}%`;
        shipPreview.style.height = `${(frame.height / FRAME_HEIGHT) * 100}%`;
        shipPreview.style.left = `${((layout.ship.x + frame.offsetX) / FRAME_WIDTH) * 100}%`;
        shipPreview.style.top = `${((layout.ship.y + frame.offsetY) / FRAME_HEIGHT) * 100}%`;
        shipPreview.style.transform = shipOverlayTransform();
        renderShipAnimation();
        applyPreviewOverride('ship');
      }
      return;
    }

    if (!ballCache.has(option.path)) {
      let [url, info] = await Promise.all([
        spriteUrl(game, option.path),
        spriteFrameInfo(game, option.path),
      ]);

      if (url === undefined && layout.ballOverlay?.sequence !== undefined) {
        [url, info] = await Promise.all([
          spriteUrl(game, layout.ballOverlay.sequence),
          spriteFrameInfo(game, layout.ballOverlay.sequence),
        ]);
      }

      ballCache.set(
        option.path,
        url === undefined ? undefined : { url, frames: info.frames, fps: info.fps },
      );
    }

    const entry = ballCache.get(option.path);

    if (entry !== undefined && selected.ball === option.path) {
      ballPreviewSheet.style.setProperty('--ball-frames', String(Math.max(1, entry.frames)));
      ballPreviewSheet.style.setProperty(
        '--ball-duration',
        `${Math.max(1, entry.frames) / Math.max(1, entry.fps)}s`,
      );
      ballPreviewSheet.src = entry.url;
      applyPreviewOverride('ball');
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
      if (kind === 'ship') {
        suppressedHover = picked.path;
        tooltip.hidden = true;
      }
      void playSelectEffect(game, kind, kind === 'ship' ? shipPreview : ballPreview);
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
    slot: {
      id: string;
      position: { x: number; y: number };
      size: { x: number; y: number };
      title?: string;
      toolTip?: string;
      sizeAutomatically?: boolean;
      opacity?: number;
    },
    icon: HTMLElement | undefined,
  ): HTMLButtonElement {
    const button = document.createElement('button');
    const title = t(dumpKeys.myStuffTitle(slot.id), undefined, slot.title ?? '');
    const toolTip = t(dumpKeys.myStuffTooltip(slot.id), undefined, slot.toolTip ?? '');

    button.type = 'button';
    button.className = `menu__slot menu__slot--${kind}`;
    button.tabIndex = -1;
    button.dataset.menuNavigation = 'ignore';
    button.dataset.path = option.path;
    button.setAttribute('aria-disabled', String(!option.unlocked));
    button.style.opacity = String(option.unlocked ? (slot.opacity ?? 1) : 0);
    button.dataset.sizeAutomatically = String(slot.sizeAutomatically ?? false);
    const displayName = t(dumpKeys.selectableName(option.path), undefined, option.name);

    button.title =
      toolTip.length > 0
        ? toolTip
        : option.unlocked
          ? displayName
          : Number.isFinite(option.experience)
            ? t('menu.lockedXp', { name: displayName, xp: option.experience })
            : t('menu.locked', { name: displayName });
    button.setAttribute(
      'aria-label',
      title.length > 0
        ? title
        : option.unlocked
          ? displayName
          : t('menu.lockedAria', { name: displayName }),
    );
    if (!option.unlocked) button.classList.add('menu__slot--locked');
    if (icon !== undefined) button.append(icon);
    if (slot.sizeAutomatically === true) {
      button.style.left = `${(slot.position.x / FRAME_WIDTH) * 100}%`;
      button.style.top = `${(slot.position.y / FRAME_HEIGHT) * 100}%`;
    } else {
      place(button, slot.position.x, slot.position.y, slot.size.x, slot.size.y);
    }
    button.addEventListener('click', () => {
      void pick(kind, option);
    });
    slots.push({
      kind,
      option,
      button,
      title,
      toolTip,
      baseOpacity: slot.opacity ?? 1,
    });

    return button;
  }

  const syncSlot = (slot: (typeof slots)[number]): void => {
    const { button, option } = slot;
    const displayName = t(dumpKeys.selectableName(option.path), undefined, option.name);

    button.dataset.path = option.path;
    button.setAttribute('aria-disabled', String(!option.unlocked));
    button.style.opacity = String(option.unlocked ? slot.baseOpacity : 0);
    button.classList.toggle('menu__slot--locked', !option.unlocked);
    button.title =
      slot.toolTip.length > 0
        ? slot.toolTip
        : option.unlocked
          ? displayName
          : Number.isFinite(option.experience)
            ? t('menu.lockedXp', { name: displayName, xp: option.experience })
            : t('menu.locked', { name: displayName });
    button.setAttribute(
      'aria-label',
      slot.title.length > 0
        ? slot.title
        : option.unlocked
          ? displayName
          : t('menu.lockedAria', { name: displayName }),
    );
  };

  const refreshProfile = async (): Promise<void> => {
    const selectables = await game.selectables();

    for (const kind of ['ship', 'ball'] as const) {
      const list = kind === 'ship' ? selectables.ships : selectables.balls;
      const byPath = new Map(list.options.map((option) => [option.path, option]));

      options[kind] = list.options as MenuOption[];

      for (const slot of slots) {
        if (slot.kind !== kind) continue;

        const next = byPath.get(slot.option.path);
        if (next === undefined) continue;

        Object.assign(slot.option, next);
        syncSlot(slot);
      }
    }

    await Promise.all([
      applySelection('ship', selectables.ships.current),
      applySelection('ball', selectables.balls.current),
    ]);
  };

  const onProfile = (): void => {
    void refreshProfile().catch((cause: unknown) => {
      logLoad('menu: could not refresh the profile', cause);
    });
  };

  window.addEventListener(PROFILE_EVENT, onProfile);

  const [shipIcons, ballIcons, decorations, shipSheets] = await Promise.all([
    Promise.all(options.ship.map((option) => shipIcon(game, option, shipIconCleanups))),
    Promise.all(options.ball.map((option) => ballIcon(game, option))),
    Promise.all(overlay.images.map((image) => decoration(game, image))),
    game.ships(),
  ]);

  for (const image of decorations) {
    if (image !== undefined) selection.append(image);
  }

  const sheets = new Map([...shipSheets.values()].map((sheet) => [sheet.sequence, sheet]));
  const specialties = new Map<string, ReadonlyArray<SpecialtyEntry>>();
  const hoverIcons = new Map<string, string | undefined>();
  const specialtyIcons = new Map<string, { url: string; sequence: SpriteSequence } | undefined>();

  await Promise.all(
    options.ship.map(async (option) => {
      const sheet = sheets.get(option.path);
      const merged = new Map<string, SpecialtyEntry>();

      for (const powerUp of sheet === undefined ? [] : await game.specialtiesOf(sheet)) {
        const existing = merged.get(powerUp.name);

        if (existing === undefined) {
          merged.set(powerUp.name, {
            name: powerUp.name,
            sequence: powerUp.sequence,
            count: 1,
          });
        } else {
          existing.count += 1;
        }
      }

      specialties.set(option.path, [...merged.values()]);
      hoverIcons.set(option.path, await shipIconUrl(game, option, specialty.hoverSequence));
    }),
  );

  const sequences = new Set([
    ...[...specialties.values()].flatMap((list) => list.map((powerUp) => powerUp.sequence)),
    ...specialty.items.flatMap((item) =>
      item.iconSequence === undefined ? [] : [item.iconSequence],
    ),
  ]);

  await Promise.all(
    [...sequences].map(async (sequence) => {
      if (sequence.length === 0) return;

      const [url, info] = await Promise.all([
        spriteUrl(game, sequence),
        spriteSequence(game, sequence),
      ]);

      specialtyIcons.set(
        sequence,
        url === undefined || info === undefined ? undefined : { url, sequence: info },
      );
    }),
  );

  tooltip = document.createElement('div');
  const tooltipBackground = document.createElement('img');
  const tooltipHover = document.createElement('img');
  const tooltipTitle = document.createElement('p');
  const tooltipRows: TooltipRow[] = Array.from({ length: 4 }, () => {
    const row = document.createElement('div');
    const icon = document.createElement('span');
    const sprite = document.createElement('span');
    const label = document.createElement('span');
    const count = document.createElement('span');

    row.className = 'menu__specialty-row';
    icon.className = 'menu__specialty-icon';
    sprite.className = 'menu__specialty-sprite';
    label.className = 'menu__specialty-label';
    count.className = 'menu__specialty-count';
    icon.append(sprite, count);
    row.append(icon, label);

    return { row, icon, sprite, label, count, state: undefined };
  });
  let specialtyRaf: number | undefined;

  const animateSpecialty = (time: number): void => {
    if (tooltip.hidden) {
      specialtyRaf = undefined;
      return;
    }

    for (const row of tooltipRows) {
      if (row.row.hidden || row.state === undefined) continue;

      const { sequence, scale } = row.state;
      const frameIndex = Math.floor((time / 1000) * sequence.fps) % sequence.frames.length;

      paintSprite(row.sprite, sequence, frameIndex, scale);
    }

    specialtyRaf = window.requestAnimationFrame(animateSpecialty);
  };

  tooltip.className = 'menu__specialty';
  tooltip.hidden = true;
  tooltipBackground.className = 'menu__specialty-bg';
  tooltipBackground.alt = '';
  tooltipBackground.draggable = false;
  tooltipHover.className = 'menu__specialty-hover';
  tooltipHover.alt = '';
  tooltipHover.draggable = false;
  tooltipTitle.className = 'menu__specialty-title';
  tooltip.append(
    tooltipBackground,
    tooltipHover,
    tooltipTitle,
    ...tooltipRows.map((row) => row.row),
  );

  const tooltipFont = fontVariable(specialty.font) ?? fontVariable(overlay.font ?? layout.font);

  if (tooltipFont !== undefined) {
    tooltip.style.fontFamily = tooltipFont;
  }
  menu.dataset.frameToPreview = frameToPreview;
  tooltip.dataset.frameToPreview = frameToPreview;

  if (specialty.background !== undefined) {
    const { position } = specialty.background;
    const [url, hotspot] = await Promise.all([
      spriteUrl(game, specialty.background.image),
      spriteHotspot(game, specialty.background.image),
    ]);

    if (url !== undefined) {
      tooltipBackground.src = url;
      tooltipBackground.style.opacity = String(specialty.background.opacity ?? 1);
      await tooltipBackground.decode().catch(() => undefined);
      place(
        tooltipBackground,
        position.x - (hotspot?.x ?? 0),
        position.y - (hotspot?.y ?? 0),
        tooltipBackground.naturalWidth,
        tooltipBackground.naturalHeight,
      );
    }
  }

  if (specialty.hover !== undefined) {
    center(tooltipHover, specialty.hover.x, specialty.hover.y);
    tooltipHover.style.opacity = String(specialty.hoverOpacity ?? 1);
    tooltipHover.style.transform = `translate(-50%, -50%) rotate(${specialty.hoverRotate ?? 0}deg) scale(${specialty.hoverScale ?? 1})`;
  }

  if (specialty.title !== undefined) {
    const title = specialty.title;
    const justification = String(title.justification ?? '').toLowerCase();
    const titleFont = fontVariable(title.font);

    tooltipTitle.textContent = t(dumpKeys.myStuffTitle('ShipSpecialty'), undefined, title.text);
    tooltipTitle.style.left = `${(title.position.x / FRAME_WIDTH) * 100}%`;
    tooltipTitle.style.top = `${(title.position.y / FRAME_HEIGHT) * 100}%`;
    tooltipTitle.style.width = `${(title.width / FRAME_WIDTH) * 100}%`;
    tooltipTitle.style.opacity = String(title.opacity ?? 1);
    if (titleFont !== undefined) tooltipTitle.style.fontFamily = titleFont;
    if (justification.includes('center')) tooltipTitle.style.textAlign = 'center';
    else if (justification.includes('right')) tooltipTitle.style.textAlign = 'right';
    else if (justification.length > 0) tooltipTitle.style.textAlign = 'left';
    if (title.pixelsBetweenLines !== undefined) {
      tooltipTitle.style.lineHeight = `calc(1em + ${title.pixelsBetweenLines}px)`;
    }
    if (title.centerVertically === true) {
      tooltipTitle.style.display = 'flex';
      tooltipTitle.style.alignItems = 'center';
    }
    if (typeof title.height === 'number') {
      tooltipTitle.style.height = `${title.height}px`;
    } else if (typeof title.height === 'string' && /^\d+(\.\d+)?px$/.test(title.height)) {
      tooltipTitle.style.height = title.height;
    }
  }

  specialty.items.forEach((item, index) => {
    const row = tooltipRows[index];

    if (row === undefined) return;

    const anchor = item.icon ?? item.text;

    if (anchor === undefined) return;

    row.row.style.left = `${(anchor.x / FRAME_WIDTH) * 100}%`;
    row.row.style.top = `${(anchor.y / FRAME_HEIGHT) * 100}%`;
  });

  const showSpecialty = (option: MenuOption): void => {
    if (!option.unlocked) {
      tooltip.hidden = true;
      return;
    }

    if (suppressedHover === option.path) return;

    suppressedHover = undefined;

    const powerUps = specialties.get(option.path) ?? [];
    const hoverIcon = hoverIcons.get(option.path);

    tooltipHover.hidden = hoverIcon === undefined;
    if (hoverIcon !== undefined) tooltipHover.src = hoverIcon;

    tooltipRows.forEach((row, index) => {
      const powerUp = powerUps[index];
      const iconSequence = specialty.items[index]?.iconSequence;
      const icon =
        powerUp === undefined
          ? undefined
          : (specialtyIcons.get(powerUp.sequence) ??
            (iconSequence === undefined ? undefined : specialtyIcons.get(iconSequence)));

      if (powerUp === undefined || icon === undefined) {
        row.row.hidden = true;
        row.label.textContent = '';
        row.label.title = '';
        row.count.textContent = '';
        row.state = undefined;
        return;
      }

      const style = specialty.items[index];

      row.row.hidden = false;
      row.icon.hidden = false;
      row.icon.style.opacity = String(style?.iconOpacity ?? 1);
      row.icon.style.transform = `rotate(${style?.iconRotate ?? 0}deg) scale(${style?.iconScale ?? 1})`;
      const powerUpName = t(dumpKeys.powerUpName(powerUp.name), undefined, powerUp.name);

      row.label.textContent = truncate(powerUpName, SPECIALTY_NAME_LIMIT);
      row.label.title = powerUpName;
      row.label.style.opacity = String(style?.textOpacity ?? 1);
      if (style?.textFont !== undefined) {
        row.label.style.fontFamily = fontVariable(style.textFont) ?? '';
      }
      if (style?.textJustification !== undefined) {
        const justification = style.textJustification.toLowerCase();
        row.label.style.textAlign = justification.includes('center')
          ? 'center'
          : justification.includes('right')
            ? 'right'
            : 'left';
      }
      if (style?.textPixelsBetweenLines !== undefined) {
        row.label.style.lineHeight = `calc(1em + ${style.textPixelsBetweenLines}px)`;
      }
      row.row.style.alignItems = 'center';
      if (typeof style?.textHeight === 'number') {
        row.label.style.height = `${style.textHeight}px`;
      } else if (
        typeof style?.textHeight === 'string' &&
        /^\d+(\.\d+)?px$/.test(style.textHeight)
      ) {
        row.label.style.height = style.textHeight;
      }
      row.count.textContent = powerUp.count > 1 ? `${powerUp.count}x` : '';
      row.sprite.style.backgroundImage = `url("${icon.url}")`;
      row.state = { sequence: icon.sequence, scale: 1 };
    });

    tooltip.hidden = false;

    for (const row of tooltipRows) {
      if (row.row.hidden || row.state === undefined) continue;

      const { sequence } = row.state;
      const box = row.icon.getBoundingClientRect();
      const { scale, left, top } = fitSprite(sequence, box.width, box.height);

      row.sprite.style.left = `${left}px`;
      row.sprite.style.top = `${top}px`;
      row.state = { sequence, scale };
    }

    if (specialtyRaf === undefined) {
      specialtyRaf = window.requestAnimationFrame(animateSpecialty);
    }
  };

  const resolveSlots = (
    kind: SelectableKind,
    list: readonly MenuOption[],
    defaultSlots: typeof layout.ships,
    overrides: ModUiBox[] | undefined,
    icons: ReadonlyArray<HTMLElement | undefined>,
  ): Array<{
    option: MenuOption;
    slot: {
      id: string;
      position: { x: number; y: number };
      size: { x: number; y: number };
      title: string;
      toolTip: string;
      sizeAutomatically: boolean;
      opacity: number;
    };
    icon: HTMLElement | undefined;
  }> => {
    const fallbackId = (index: number): string =>
      `${kind === 'ship' ? 'S' : 'B'}_${String(index).padStart(2, '0')}`;

    if (overrides === undefined) {
      return list
        .slice(0, kind === 'ship' ? SHIP_GRID_SLOTS : list.length)
        .flatMap((option, index) => {
          const slot = defaultSlots[index];

          return slot === undefined
            ? []
            : [
                {
                  option,
                  slot: {
                    id: slot.id,
                    position: { x: slot.position.x, y: slot.position.y },
                    size: { x: slot.size.x, y: slot.size.y },
                    title: slot.title,
                    toolTip: slot.toolTip,
                    sizeAutomatically: slot.sizeAutomatically,
                    opacity: slot.opacity,
                  },
                  icon: icons[index],
                },
              ];
        });
    }

    const resolved: Array<{
      option: MenuOption;
      slot: {
        id: string;
        position: { x: number; y: number };
        size: { x: number; y: number };
        title: string;
        toolTip: string;
        sizeAutomatically: boolean;
        opacity: number;
      };
      icon: HTMLElement | undefined;
    }> = [];

    overrides.forEach((override, index) => {
      if (override.hidden === true) return;

      const option =
        override.option === undefined
          ? list[index]
          : list.find(
              (candidate) =>
                candidate.path === override.option || candidate.name === override.option,
            );

      if (option === undefined) return;

      const optionIndex = list.indexOf(option);
      const base =
        (override.id === undefined
          ? undefined
          : defaultSlots.find((candidate) => candidate.id === override.id)) ?? defaultSlots[index];
      const id = override.id ?? base?.id ?? fallbackId(index);

      resolved.push({
        option,
        slot: {
          id,
          position: {
            x: override.x ?? base?.position.x ?? 0,
            y: override.y ?? base?.position.y ?? 0,
          },
          size: {
            x: override.width ?? base?.size.x ?? 0,
            y: override.height ?? base?.size.y ?? 0,
          },
          title: override.title ?? base?.title ?? '',
          toolTip: override.toolTip ?? base?.toolTip ?? '',
          sizeAutomatically: override.sizeAutomatically ?? base?.sizeAutomatically ?? false,
          opacity: override.opacity ?? base?.opacity ?? 1,
        },
        icon: icons[optionIndex],
      });
    });

    return resolved;
  };

  for (const { option, slot, icon } of resolveSlots(
    'ship',
    options.ship,
    layout.ships,
    modLayout.ships,
    shipIcons,
  )) {
    const button = createSlot('ship', option, slot, icon);

    button.addEventListener('mouseenter', () => showSpecialty(option));
    button.addEventListener('mouseleave', () => {
      tooltip.hidden = true;
    });
    button.addEventListener('focus', () => showSpecialty(option));
    button.addEventListener('blur', () => {
      tooltip.hidden = true;
    });
    ships.append(button);
  }

  for (const { option, slot, icon } of resolveSlots(
    'ball',
    options.ball,
    layout.balls,
    modLayout.balls,
    ballIcons,
  )) {
    balls.append(createSlot('ball', option, slot, icon));
  }

  const onSelectable = (event: Event): void => {
    const detail = (event as CustomEvent<SelectableEventDetail>).detail;

    if (detail === undefined) return;
    if (detail.kind !== 'ship' && detail.kind !== 'ball') return;

    void applySelection(detail.kind, detail.path);
  };

  window.addEventListener(SELECTABLE_EVENT, onSelectable);

  nav.className = 'menu__nav';
  nav.setAttribute('aria-label', t('menu.aria'));

  const buttonActions: Record<string, { action: MenuAction; labelKey: string }> = {
    Continue: { action: 'play', labelKey: 'menu.play' },
    Stop: { action: 'exit', labelKey: 'menu.exit' },
  };
  type DumpButton = (typeof layout.buttons)[number];
  const dumpButtons = new Map<
    string,
    { action: MenuAction; labelKey: string; label: string; button: DumpButton }
  >();

  for (const button of layout.buttons) {
    const mapped = buttonActions[button.id];

    if (mapped === undefined) continue;

    const label =
      button.id === 'Stop'
        ? t('menu.exit')
        : button.title.length > 0
          ? t(dumpKeys.myStuffTitle(button.id), undefined, button.title)
          : t(mapped.labelKey);

    dumpButtons.set(button.id, {
      ...mapped,
      label,
      button,
    });
  }

  const defaultByAction = new Map(ITEMS.map((item) => [item.action, item]));
  const navItems: Array<{
    action: MenuAction;
    labelKey: string;
    button?: DumpButton;
  }> = [];
  const pushAction = (action: MenuAction): void => {
    const mapped = [...dumpButtons.values()].find((entry) => entry.action === action);
    const fallback = defaultByAction.get(action);

    if (mapped === undefined && fallback === undefined) return;

    navItems.push({
      action,
      labelKey: mapped?.labelKey ?? fallback!.labelKey,
      button: mapped?.button,
    });
  };

  pushAction('play');
  pushAction('select');
  pushAction('multiplayer');
  pushAction('options');
  if (isTauri()) pushAction('exit');

  const buttonArt = new Map<string, { normal?: string; hover?: string; pressed?: string }>();
  const resolveButtonArt = async (name: string): Promise<string | undefined> =>
    name.length === 0 || name === '!None' ? undefined : spriteUrl(game, name);

  for (const dumpButton of layout.buttons) {
    const [normal, hover, pressed] = await Promise.all([
      resolveButtonArt(dumpButton.normalImage),
      resolveButtonArt(dumpButton.hoverImage),
      resolveButtonArt(dumpButton.pressedImage),
    ]);

    if (normal !== undefined || hover !== undefined || pressed !== undefined) {
      buttonArt.set(dumpButton.id, { normal, hover, pressed });
    }
  }

  const navButtons: Array<{
    button: HTMLButtonElement;
    action: MenuAction;
    labelKey: string;
    dumpButton?: DumpButton;
  }> = [];
  const specialtyTitle = specialty.title?.text ?? '';

  const navLabel = (labelKey: string, dumpButton?: DumpButton): string => {
    if (dumpButton === undefined) return t(labelKey);
    if (dumpButton.id === 'Stop') return t('menu.exit');
    if (dumpButton.id === 'Continue') return t('menu.play');
    if (dumpButton.title.length > 0) {
      return t(dumpKeys.myStuffTitle(dumpButton.id), undefined, dumpButton.title);
    }

    return t(labelKey);
  };

  const applyLocale = (): void => {
    nav.setAttribute('aria-label', t('menu.aria'));
    version.textContent = t('app.version', { version: __APP_VERSION__ });
    tooltipTitle.textContent = t(dumpKeys.myStuffTitle('ShipSpecialty'), undefined, specialtyTitle);

    for (const entry of navButtons) {
      const override = modLayout.buttons?.[entry.dumpButton?.id ?? entry.action];
      const label = override?.label ?? navLabel(entry.labelKey, entry.dumpButton);

      entry.button.textContent = label;
      if (entry.dumpButton !== undefined) {
        entry.button.title =
          override?.toolTip ??
          override?.title ??
          (entry.dumpButton.toolTip
            ? t(dumpKeys.myStuffTooltip(entry.dumpButton.id), undefined, entry.dumpButton.toolTip)
            : entry.dumpButton.title || label);
      }
    }
  };

  for (const { action, labelKey, button: dumpButton } of navItems) {
    const button = document.createElement('button');
    const label = navLabel(labelKey, dumpButton);
    const override = modLayout.buttons?.[dumpButton?.id ?? action];

    button.type = 'button';
    button.className = 'menu__item';
    button.dataset.action = action;
    button.textContent = override?.label ?? label;
    navButtons.push({ button, action, labelKey, dumpButton });
    if (dumpButton !== undefined) {
      const art = buttonArt.get(dumpButton.id);
      const align = (value: string): string => {
        const normalized = value.toLowerCase();

        return normalized.includes('center')
          ? 'center'
          : normalized.includes('right')
            ? 'flex-end'
            : 'flex-start';
      };

      button.dataset.overlayId = dumpButton.id;
      button.dataset.skinTheme = dumpButton.skinTheme;
      button.dataset.getPositionFromImages = String(dumpButton.getPositionFromImages);
      button.style.opacity = String(dumpButton.opacity);
      button.style.justifyContent = align(dumpButton.textJustification);
      button.style.textAlign =
        align(dumpButton.textJustification) === 'center'
          ? 'center'
          : align(dumpButton.textJustification) === 'flex-end'
            ? 'right'
            : 'left';
      button.title = dumpButton.toolTip
        ? t(dumpKeys.myStuffTooltip(dumpButton.id), undefined, dumpButton.toolTip)
        : dumpButton.title || label;
      if (dumpButton.toggleable) button.setAttribute('aria-pressed', 'false');
      if (dumpButton.maximumSize.x > 0) {
        button.style.maxWidth = `${(dumpButton.maximumSize.x / FRAME_WIDTH) * 100}%`;
      }
      if (dumpButton.maximumSize.y > 0) {
        button.style.maxHeight = `${(dumpButton.maximumSize.y / FRAME_HEIGHT) * 100}%`;
      }
      if (art !== undefined) {
        const hotSpot = dumpButton.hotSpotJustification.toLowerCase();
        const backgroundPosition = hotSpot.includes('center')
          ? 'center'
          : hotSpot.includes('right')
            ? 'right center'
            : hotSpot.includes('left')
              ? 'left center'
              : 'center';
        const apply = (url: string | undefined): void => {
          if (url === undefined) return;

          button.style.backgroundImage = `url("${url}")`;
          button.style.backgroundSize = '100% 100%';
          button.style.backgroundRepeat = 'no-repeat';
          button.style.backgroundPosition = backgroundPosition;
        };

        apply(art.normal ?? art.hover ?? art.pressed);
        button.addEventListener('mouseenter', () => apply(art.hover ?? art.normal));
        button.addEventListener('mouseleave', () => apply(art.normal ?? art.hover));
        button.addEventListener('mousedown', () => apply(art.pressed ?? art.hover ?? art.normal));
        button.addEventListener('mouseup', () => apply(art.hover ?? art.normal));
        button.addEventListener('focus', () => apply(art.hover ?? art.normal));
        button.addEventListener('blur', () => apply(art.normal ?? art.hover));
      }
    }
    button.addEventListener('click', () => {
      if (dumpButton?.toggleable === true) {
        const pressed = button.getAttribute('aria-pressed') === 'true';

        button.setAttribute('aria-pressed', String(!pressed));
      }
      logLoad(`menu: ${action}`);
      handlers.onAction?.(action);
      menu.dispatchEvent(new CustomEvent('carom:menu', { detail: { action }, bubbles: true }));
    });

    if (override !== undefined) {
      if (override.hidden !== undefined) button.hidden = override.hidden;
      if (override.opacity !== undefined) button.style.opacity = String(override.opacity);
      if (override.toolTip !== undefined || override.title !== undefined) {
        button.title = override.toolTip ?? override.title ?? '';
      }

      const positioned =
        override.x !== undefined ||
        override.y !== undefined ||
        override.width !== undefined ||
        override.height !== undefined;

      if (positioned) {
        button.classList.add('menu__item--positioned');
        if (override.x !== undefined) button.style.left = `${(override.x / FRAME_WIDTH) * 100}%`;
        if (override.y !== undefined) button.style.top = `${(override.y / FRAME_HEIGHT) * 100}%`;
        if (override.width !== undefined) {
          button.style.width = `${(override.width / FRAME_WIDTH) * 100}%`;
        }
        if (override.height !== undefined) {
          button.style.height = `${(override.height / FRAME_HEIGHT) * 100}%`;
        }
        nav.append(button);
        continue;
      }
    }

    actions.append(button);
  }

  nav.append(actions);

  version.className = 'menu__version';
  applyLocale();
  stopLocale = onLocaleChange(applyLocale);

  selection.append(ballPreview, shipPreview, ships, balls, tooltip);
  stage.append(background, frame, selection, nav, version);
  menu.append(stage);
  document.body.append(menu);

  await Promise.all([applySelection('ship', selected.ship), applySelection('ball', selected.ball)]);

  // Focus the first item so the menu works with the keyboard right away.
  nav.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });

  return menu;
}
