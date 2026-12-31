/**
 * The "Ship Specialty" tooltip shown when a ship is hovered.
 *
 * The picker uses the same data as the main menu: the ship style sheet lists
 * its specialty power-ups and the power-up catalogue resolves the names.
 *
 * @module web/ui/ship-specialty
 */

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { dumpKeys } from '#web/i18n/dump.js';
import {
  createAnimatedSprite,
  findSpriteKey,
  spriteSequence,
  spriteUrl,
  spriteUrlByKey,
} from '#web/utils/sprites.js';

/** One specialty row. */
export interface ShipSpecialtyPowerUp {
  readonly name: string;
  readonly sequence: string;
  readonly count: number;
}

/** Loaded data for one ship. */
export interface ShipSpecialtyData {
  readonly powerUps: readonly ShipSpecialtyPowerUp[];
  readonly iconUrl?: string;
  readonly iconSequence?: Awaited<ReturnType<typeof spriteSequence>>;
}

/** The tooltip element and its lifecycle. */
export interface ShipSpecialtyTooltip {
  /** Element to append to the document. */
  readonly element: HTMLElement;
  /** Shows the tooltip next to an anchor. */
  show(anchor: HTMLElement, ship: { name: string; path: string }): Promise<void>;
  /** Hides the tooltip. */
  hide(): void;
  /** Stops animations and removes the element. */
  destroy(): void;
}

/**
 * Loads the specialty list of a ship, reusing the exact same join as the menu.
 *
 * @param game Game whose dump is read.
 * @param ship Ship name and path.
 * @returns The rows and the hover icon.
 */
export async function loadShipSpecialty(
  game: Game,
  ship: { name: string; path: string },
): Promise<ShipSpecialtyData> {
  const ships = await game.ships();
  const sheet = [...ships.values()].find((candidate) => candidate.sequence === ship.path);
  const merged = new Map<string, ShipSpecialtyPowerUp>();

  for (const powerUp of sheet === undefined ? [] : await game.specialtiesOf(sheet)) {
    const existing = merged.get(powerUp.name);

    if (existing === undefined) {
      merged.set(powerUp.name, { name: powerUp.name, sequence: powerUp.sequence, count: 1 });
    } else {
      merged.set(powerUp.name, { ...existing, count: existing.count + 1 });
    }
  }

  const iconKey =
    (await findSpriteKey(game, `Player Ship/Main Menu Ships/Big ${ship.name}`)) ??
    (await findSpriteKey(game, `Player Ship/Main Menu Ships/Icon ${ship.name}`)) ??
    ship.path;
  const [iconUrl, iconSequence] = await Promise.all([
    spriteUrlByKey(game, iconKey),
    spriteSequence(game, iconKey),
  ]);

  return {
    powerUps: [...merged.values()],
    iconUrl,
    iconSequence,
  };
}

/**
 * Creates the tooltip once and reuses it for every ship.
 *
 * @param game Game whose dump is read.
 * @returns The tooltip handle.
 */
export function createShipSpecialtyTooltip(game: Game): ShipSpecialtyTooltip {
  const element = document.createElement('aside');
  const panel = document.createElement('div');
  const title = document.createElement('p');
  const shipImage = document.createElement('span');
  const list = document.createElement('ul');
  const cache = new Map<string, ShipSpecialtyData>();
  let sprites: Array<{ destroy(): void }> = [];
  let request = 0;

  element.className = 'ship-tooltip';
  element.hidden = true;
  element.setAttribute('role', 'tooltip');
  panel.className = 'ship-tooltip__panel';
  title.className = 'ship-tooltip__title';
  title.textContent = t('specialty.title');
  shipImage.className = 'ship-tooltip__ship';
  list.className = 'ship-tooltip__list';
  panel.append(title, shipImage, list);
  element.append(panel);
  document.body.append(element);

  const clearSprites = (): void => {
    for (const sprite of sprites) sprite.destroy();
    sprites = [];
    shipImage.replaceChildren();
  };

  const hide = (): void => {
    request += 1;
    element.hidden = true;
    clearSprites();
  };

  return {
    element,
    async show(anchor, ship) {
      const id = ++request;

      try {
        let data = cache.get(ship.path);

        if (data === undefined) {
          data = await loadShipSpecialty(game, ship);
          cache.set(ship.path, data);
        }

        if (id !== request) return;

        clearSprites();
        list.replaceChildren();
        shipImage.hidden = data.iconUrl === undefined;
        if (data.iconUrl !== undefined) {
          const frame = data.iconSequence?.frames[0];
          const scale = frame === undefined ? 1 : Math.min(1, 72 / frame.width, 40 / frame.height);
          const sprite = createAnimatedSprite({
            width: Math.max(1, Math.round((frame?.width ?? 72) * scale)),
            height: Math.max(1, Math.round((frame?.height ?? 40) * scale)),
            className: 'ship-tooltip__ship-sprite',
          });

          sprite.set(data.iconUrl, data.iconSequence);
          sprites.push(sprite);
          shipImage.append(sprite.element);
        }

        if (data.powerUps.length === 0) {
          const empty = document.createElement('li');

          empty.className = 'ship-tooltip__empty';
          empty.textContent = t('specialty.empty');
          list.append(empty);
        }

        for (const powerUp of data.powerUps) {
          const row = document.createElement('li');
          const icon = document.createElement('span');
          const label = document.createElement('span');
          const count = document.createElement('span');
          const [url, sequence] = await Promise.all([
            spriteUrl(game, powerUp.sequence),
            spriteSequence(game, powerUp.sequence),
          ]);
          const sprite = createAnimatedSprite({
            width: 32,
            height: 24,
            className: 'ship-tooltip__icon',
          });

          sprite.set(url, sequence);
          sprites.push(sprite);
          row.className = 'ship-tooltip__row';
          label.className = 'ship-tooltip__name';
          label.textContent = t(dumpKeys.powerUpName(powerUp.name), undefined, powerUp.name);
          count.className = 'ship-tooltip__count';
          count.textContent = powerUp.count > 1 ? `${powerUp.count}x` : '';
          icon.className = 'ship-tooltip__icon-wrap';
          icon.append(sprite.element);
          row.append(icon, label, count);
          list.append(row);
        }

        const rect = anchor.getBoundingClientRect();
        const width = 250;
        const gap = 12;
        const left =
          rect.right + gap + width <= window.innerWidth
            ? rect.right + gap
            : Math.max(gap, rect.left - gap - width);
        const top = Math.max(gap, Math.min(rect.top, window.innerHeight - 250));

        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
        element.hidden = false;
      } catch {
        if (id === request) hide();
      }
    },
    hide,
    destroy() {
      request += 1;
      clearSprites();
      element.remove();
    },
  };
}
