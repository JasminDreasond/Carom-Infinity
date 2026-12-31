/**
 * The ship and ball pickers.
 *
 * Both screens are the same list: every option the rank table defines, what
 * the profile unlocked, and a preview. Picking an unlocked option writes the
 * profile immediately, so closing the window never loses a choice.
 *
 * @module web/ui/selectable-menu
 */

import type { Game } from '#api/Game.js';

import { dumpKeys } from '#web/i18n/dump.js';
import { t } from '#web/i18n/index.js';
import { playSelectSound } from '#web/ui/effect.js';
import { createShipSpecialtyTooltip } from '#web/ui/ship-specialty.js';
import { logLoad } from '#web/utils/log.js';
import { closeModal } from '#web/utils/modal.js';
import {
  createAnimatedSprite,
  findSpriteKey,
  spriteFrameInfo,
  spriteSequence,
  spriteUrlByKey,
} from '#web/utils/sprites.js';
import { truncate } from '#web/utils/text.js';

/** Which list the picker shows. */
export type SelectableKind = 'ship' | 'ball';

/** Event dispatched when the player picks a ship or a ball. */
export const SELECTABLE_EVENT = 'carom:selectable';

/** Detail of {@link SELECTABLE_EVENT}. */
export interface SelectableEventDetail {
  /** Whether a ship or a ball was picked. */
  readonly kind: SelectableKind;
  /** Path stored in the profile. */
  readonly path: string;
}

/** One option as the picker draws it. */
interface SelectableOption {
  readonly name: string;
  readonly path: string;
  readonly unlocked: boolean;
  readonly experience: number;
  readonly starter?: boolean;
}

/** Builds the preview for one card, or `undefined` when the dump has no art. */
async function preview(
  game: Game,
  kind: SelectableKind,
  option: SelectableOption,
  animations: Array<{ destroy(): void }>,
): Promise<HTMLElement | undefined> {
  if (kind === 'ship') {
    const key =
      (await findSpriteKey(game, `Player Ship/Main Menu Ships/Big ${option.name}`)) ?? option.path;
    const [url, sequence] = await Promise.all([
      spriteUrlByKey(game, key),
      spriteSequence(game, key),
    ]);

    if (url === undefined) return undefined;

    if (sequence === undefined) {
      const image = document.createElement('img');

      image.className = 'selectable-menu__image';
      image.src = url;
      image.alt = '';
      image.draggable = false;

      return image;
    }

    const sprite = createAnimatedSprite({
      width: 120,
      height: 72,
      className: 'selectable-menu__ship',
    });

    sprite.set(url, sequence);
    animations.push(sprite);

    return sprite.element;
  }

  const url = await spriteUrlByKey(game, option.path);

  if (url === undefined) return undefined;

  const { width, height, frames, fps } = await spriteFrameInfo(game, option.path);
  const size = 40;
  const scale = size / height;
  const frameWidth = width * scale;
  const frame = document.createElement('div');
  const sheet = document.createElement('img');

  frame.className = 'selectable-menu__ball';
  frame.style.width = `${frameWidth}px`;
  frame.style.height = `${size}px`;
  sheet.className = 'selectable-menu__ball-sheet';
  sheet.src = url;
  sheet.alt = '';
  sheet.draggable = false;
  sheet.style.setProperty('--ball-frames', String(Math.max(1, frames)));
  sheet.style.setProperty('--ball-duration', `${Math.max(1, frames) / Math.max(1, fps)}s`);
  frame.append(sheet);

  return frame;
}

/**
 * Opens the ship or ball picker over the menu.
 *
 * @param game Game whose profile is updated.
 * @param kind Whether the player is picking a ship or a ball.
 * @returns The overlay element.
 */
export async function showSelectableMenu(game: Game, kind: SelectableKind): Promise<HTMLElement> {
  const selectables = await game.selectables();
  const list = kind === 'ship' ? selectables.ships : selectables.balls;
  const label = kind === 'ship' ? t('selectable.kindShip') : t('selectable.kindBall');
  const titleText = kind === 'ship' ? t('selectable.shipTitle') : t('selectable.ballTitle');

  const overlay = document.createElement('div');
  const panel = document.createElement('section');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  const subtitle = document.createElement('p');
  const grid = document.createElement('div');
  const footer = document.createElement('footer');
  const status = document.createElement('p');
  const back = document.createElement('button');

  overlay.className = 'selectable-menu';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'selectable-title');

  panel.className = 'selectable-menu__panel';
  header.className = 'selectable-menu__header';

  title.className = 'selectable-menu__title';
  title.id = 'selectable-title';
  title.textContent = titleText;

  subtitle.className = 'selectable-menu__subtitle';
  subtitle.textContent =
    kind === 'ship' ? t('selectable.shipSubtitle') : t('selectable.ballSubtitle');

  header.append(title, subtitle);

  grid.className = 'selectable-menu__grid';

  const shipTooltip = kind === 'ship' ? createShipSpecialtyTooltip(game) : undefined;
  const animations: Array<{ destroy(): void }> = [];

  for (const option of list.options as SelectableOption[]) {
    const card = document.createElement('button');
    const name = document.createElement('span');
    const meta = document.createElement('span');
    const selected = option.path === list.current;

    card.type = 'button';
    card.className = 'selectable-menu__card';
    card.dataset.path = option.path;
    card.disabled = !option.unlocked;
    card.setAttribute('aria-pressed', String(selected));
    if (selected) card.classList.add('selectable-menu__card--selected');

    const art = document.createElement('span');
    art.className = 'selectable-menu__preview';
    const image = await preview(game, kind, option, animations);
    if (image !== undefined) art.append(image);

    const displayName = t(dumpKeys.selectableName(option.path), undefined, option.name);

    name.className = 'selectable-menu__name';
    name.textContent = truncate(displayName, 32, { wholeWords: true });
    name.title = displayName;

    meta.className = 'selectable-menu__meta';
    if (option.unlocked) {
      meta.textContent = option.starter ? t('selectable.starter') : t('selectable.unlocked');
    } else {
      meta.textContent = Number.isFinite(option.experience)
        ? t('selectable.lockedXp', { xp: option.experience })
        : t('selectable.locked');
      card.classList.add('selectable-menu__card--locked');
    }

    card.append(art, name, meta);

    if (shipTooltip !== undefined) {
      card.addEventListener('mouseenter', () => {
        void shipTooltip.show(card, option);
      });
      card.addEventListener('mouseleave', () => shipTooltip.hide());
      card.addEventListener('focus', () => {
        void shipTooltip.show(card, option);
      });
      card.addEventListener('blur', () => shipTooltip.hide());
    }

    card.addEventListener('click', () => {
      void (async () => {
        try {
          const picked = await game.select(kind, option.path);

          if (picked === undefined) return;

          for (const item of grid.querySelectorAll<HTMLButtonElement>('.selectable-menu__card')) {
            const active = item.dataset.path === picked.path;

            item.classList.toggle('selectable-menu__card--selected', active);
            item.setAttribute('aria-pressed', String(active));
          }

          status.textContent = t('selectable.selected', {
            name: t(dumpKeys.selectableName(picked.path), undefined, picked.name),
          });
          logLoad(`selectable: ${kind} = ${picked.path}`);
          void playSelectSound(game, kind);
          window.dispatchEvent(
            new CustomEvent<SelectableEventDetail>(SELECTABLE_EVENT, {
              detail: { kind, path: picked.path },
            }),
          );
        } catch (cause) {
          status.textContent =
            cause instanceof Error ? cause.message : t('selectable.saveFailed', { kind: label });
        }
      })();
    });

    grid.append(card);
  }

  footer.className = 'selectable-menu__footer';
  status.className = 'selectable-menu__status';
  status.setAttribute('role', 'status');
  status.textContent = t('selectable.unlockedCount', {
    available: list.available.length,
    total: list.size,
    kind: label,
  });

  back.type = 'button';
  back.className = 'selectable-menu__back';
  back.textContent = t('selectable.back');
  back.addEventListener('click', close);

  footer.append(status, back);
  panel.append(header, grid, footer);
  overlay.append(panel);
  document.body.append(overlay);

  let closing = false;

  function close(): void {
    if (closing) return;
    closing = true;
    for (const animation of animations) animation.destroy();
    animations.length = 0;
    shipTooltip?.destroy();
    window.removeEventListener('keydown', onKeyDown);
    closeModal(overlay, () => overlay.remove());

    // If the overlay closes while a locked card is hovered, the browser can
    // keep the not-allowed cursor until the pointer moves. Toggle the default
    // cursor for a frame so it repaints with the game's normal cursor.
    document.body.classList.add('cursor-default');
    window.requestAnimationFrame(() => {
      document.body.classList.remove('cursor-default');
    });
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') close();
  }

  window.addEventListener('keydown', onKeyDown);
  window.requestAnimationFrame(() => back.focus({ preventScroll: true }));

  return overlay;
}
