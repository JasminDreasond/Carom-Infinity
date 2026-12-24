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

import { logLoad } from '#web/utils/log.js';
import { findSpriteKey, spriteUrlByKey } from '#web/utils/sprites.js';

/** Which list the picker shows. */
export type SelectableKind = 'ship' | 'ball';

/** One option as the picker draws it. */
interface SelectableOption {
  readonly name: string;
  readonly path: string;
  readonly unlocked: boolean;
  readonly experience: number;
  readonly starter?: boolean;
}

/** First frame of a sequence, which is all a card needs. */
async function firstFrame(
  game: Game,
  key: string,
): Promise<{ width: number; height: number; frames: number }> {
  try {
    const document = await game.document('sprites', key);
    const list = document?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
    const frames = Array.isArray(list) ? list : list === undefined ? [] : [list];
    const first = frames[0];

    if (first === undefined) return { width: 21, height: 22, frames: 1 };

    return {
      frames: Math.max(1, frames.length),
      width: Math.max(1, Number(first.Right ?? 21) - Number(first.Left ?? 0)),
      height: Math.max(1, Number(first.Bottom ?? 22) - Number(first.Top ?? 0)),
    };
  } catch {
    return { width: 21, height: 22, frames: 1 };
  }
}

/** Builds the preview for one card, or `undefined` when the dump has no art. */
async function preview(
  game: Game,
  kind: SelectableKind,
  option: SelectableOption,
): Promise<HTMLElement | undefined> {
  if (kind === 'ship') {
    const key =
      (await findSpriteKey(game, `Player Ship/Main Menu Ships/Big ${option.name}`)) ?? option.path;
    const url = await spriteUrlByKey(game, key);

    if (url === undefined) return undefined;

    const image = document.createElement('img');

    image.className = 'selectable-menu__image';
    image.src = url;
    image.alt = '';
    image.draggable = false;

    return image;
  }

  const url = await spriteUrlByKey(game, option.path);

  if (url === undefined) return undefined;

  const { width, height, frames } = await firstFrame(game, option.path);
  const size = 64;
  const scale = size / height;
  const frameWidth = width * scale;
  const frame = document.createElement('div');

  frame.className = 'selectable-menu__ball';
  frame.style.width = `${frameWidth}px`;
  frame.style.height = `${size}px`;
  frame.style.backgroundImage = `url("${url}")`;
  frame.style.backgroundSize = `${frameWidth * frames}px ${size}px`;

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
  const label = kind === 'ship' ? 'ship' : 'ball';
  const titleText = kind === 'ship' ? 'Select Ship' : 'Select Ball';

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
    kind === 'ship' ? 'Choose the ship you want to fly.' : 'Choose the ball you want to play with.';

  header.append(title, subtitle);

  grid.className = 'selectable-menu__grid';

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
    const image = await preview(game, kind, option);
    if (image !== undefined) art.append(image);

    name.className = 'selectable-menu__name';
    name.textContent = option.name;

    meta.className = 'selectable-menu__meta';
    if (option.unlocked) {
      meta.textContent = option.starter ? 'Starter' : 'Unlocked';
    } else {
      meta.textContent = `Locked — ${option.experience} XP`;
      card.classList.add('selectable-menu__card--locked');
    }

    card.append(art, name, meta);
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

          status.textContent = `${picked.name} selected.`;
          logLoad(`selectable: ${kind} = ${picked.path}`);
        } catch (cause) {
          status.textContent =
            cause instanceof Error ? cause.message : `The ${label} could not be saved.`;
        }
      })();
    });

    grid.append(card);
  }

  footer.className = 'selectable-menu__footer';
  status.className = 'selectable-menu__status';
  status.setAttribute('role', 'status');
  status.textContent = `${list.available.length} of ${list.size} ${label}(s) unlocked`;

  back.type = 'button';
  back.className = 'selectable-menu__back';
  back.textContent = 'Back';
  back.addEventListener('click', () => {
    window.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  });

  footer.append(status, back);
  panel.append(header, grid, footer);
  overlay.append(panel);
  document.body.append(overlay);

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.requestAnimationFrame(() => back.focus({ preventScroll: true }));

  return overlay;
}
