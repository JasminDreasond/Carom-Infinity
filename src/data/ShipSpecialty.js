/**
 * The "Ship Specialty" tooltip shown while hovering a ship in the menu.
 *
 * The layout comes from two overlays: `Interface/ShipSpecialtyBackgroundOverlay`
 * carries the panel image and `Interface/ShipSpecialtyOverlay` carries the
 * hovered ship icon, the title and the four power-up rows.
 *
 * @module game/ShipSpecialty
 */

import { Vector } from '#data/Vector.js';

/**
 * One power-up row of the tooltip.
 *
 * @typedef {object} ShipSpecialtyItem
 * @property {Vector | undefined} [icon] Top-left corner of the icon, when present.
 * @property {Vector | undefined} [text] Top-left corner of the label, when present.
 */

/**
 * A point in the 800x600 frame.
 *
 * @param {unknown} value Raw `[x, y]` pair.
 * @returns {Vector | undefined} The point, when it is one.
 */
function readVector(value) {
  if (!Array.isArray(value) || value.length < 2) return undefined;

  const x = Number(value[0]);
  const y = Number(value[1]);

  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;

  return new Vector(x, y);
}

/**
 * Reads the overlay items, whether the array has one entry or many.
 *
 * @param {unknown} raw Parsed overlay document, with or without its envelope.
 * @returns {any[]} The items, in file order.
 */
function readItems(raw) {
  if (raw === null || typeof raw !== 'object') return [];

  const document = /** @type {Record<string, any>} */ (raw);
  const root =
    document.data !== null && typeof document.data === 'object' ? document.data : document;
  const list = root['Text Overlays']?.['Array Item'];

  if (list === undefined) return [];

  return Array.isArray(list) ? list : [list];
}

/**
 * The "Ship Specialty" tooltip.
 */
export class ShipSpecialty {
  /**
   * @param {object} [options] Layout values.
   * @param {{ image: string; position: Vector }} [options.background] Panel image.
   * @param {Vector} [options.hover] Centre of the hovered ship icon.
   * @param {{ text: string; position: Vector; width: number }} [options.title] Title.
   * @param {ShipSpecialtyItem[]} [options.items] Power-up rows.
   */
  constructor({ background, hover, title, items = [] } = {}) {
    /** Panel image and its position. */
    this.background = background;
    /** Centre of the hovered ship icon. */
    this.hover = hover;
    /** Title text and its box. */
    this.title = title;
    /** Power-up rows, in file order. */
    this.items = items;
  }

  /**
   * Reads the tooltip from its two overlays.
   *
   * @param {unknown} backgroundRaw `Interface/ShipSpecialtyBackgroundOverlay`.
   * @param {unknown} overlayRaw `Interface/ShipSpecialtyOverlay`.
   * @returns {ShipSpecialty} The tooltip.
   */
  static from(backgroundRaw, overlayRaw) {
    /** @type {{ image: string; position: Vector } | undefined} */
    let background;
    /** @type {Vector | undefined} */
    let hover;
    /** @type {{ text: string; position: Vector; width: number } | undefined} */
    let title;
    /** @type {Map<number, { icon?: Vector; text?: Vector }>} */
    const rows = new Map();

    for (const item of readItems(backgroundRaw)) {
      if (item === null || typeof item !== 'object') continue;
      if (typeof item.Image !== 'string' || item.Image.length === 0) continue;

      const position = readVector(item.Position);

      if (position !== undefined) background = { image: item.Image, position };
    }

    for (const item of readItems(overlayRaw)) {
      if (item === null || typeof item !== 'object') continue;

      const id = String(item.ID ?? '');
      const position = readVector(item.Position ?? item['Text Bounds Left']);

      if (id === 'HoverShip') {
        hover = position;
        continue;
      }

      if (id === '' && typeof item['Text String'] === 'string' && position !== undefined) {
        title = {
          text: item['Text String'],
          position,
          width: Number(item['Text Bounds Width'] ?? 0),
        };
        continue;
      }

      const text = /^Item(\d+)Text$/.exec(id);
      if (text !== null && position !== undefined) {
        const index = Number(text[1]);

        rows.set(index, { ...rows.get(index), text: position });
        continue;
      }

      const icon = /^Player1Item(\d+)Icon$/.exec(id);
      if (icon !== null && position !== undefined) {
        const index = Number(icon[1]);

        rows.set(index, { ...rows.get(index), icon: position });
      }
    }

    const items = [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);

    return new ShipSpecialty({ background, hover, title, items });
  }

  /**
   * Whether the tooltip has nothing to draw.
   *
   * @returns {boolean} `true` when there is no background and no row.
   */
  get isEmpty() {
    return this.background === undefined && this.items.length === 0;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ShipSpecialty(${this.items.length} item(s))`;
  }
}
