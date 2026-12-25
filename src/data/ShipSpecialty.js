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
 * @property {number} [iconScale] `Scale` of the icon overlay.
 * @property {number} [iconRotate] `Rotate` of the icon overlay, in degrees.
 * @property {number} [iconOpacity] `Opacity` of the icon overlay.
 * @property {string} [iconSequence] `Sequence` of the icon overlay.
 * @property {string} [textFont] `Text Font` of the label overlay.
 * @property {string} [textJustification] `Justification` of the label overlay.
 * @property {number} [textPixelsBetweenLines] `Pixels Between Lines` of the label overlay.
 * @property {boolean} [textCenterVertically] `m_CenterVertically` of the label overlay.
 * @property {number} [textOpacity] `Opacity` of the label overlay.
 * @property {unknown} [textHeight] `Text Bounds Height` of the label overlay.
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
 * Reads the overlay root, whether it has the `{ data }` envelope or not.
 *
 * @param {unknown} raw Parsed overlay document.
 * @returns {Record<string, any> | undefined} The root object.
 */
function readRoot(raw) {
  if (raw === null || typeof raw !== 'object') return undefined;

  const document = /** @type {Record<string, any>} */ (raw);

  return document.data !== null && typeof document.data === 'object' ? document.data : document;
}

/**
 * The "Ship Specialty" tooltip.
 */
export class ShipSpecialty {
  /**
   * @param {object} [options] Layout values.
   * @param {{ image: string; position: Vector; opacity?: number }} [options.background] Panel image.
   * @param {Vector} [options.hover] Centre of the hovered ship icon.
   * @param {number} [options.hoverScale] `Scale` of the hovered ship overlay.
   * @param {number} [options.hoverRotate] `Rotate` of the hovered ship overlay.
   * @param {number} [options.hoverOpacity] `Opacity` of the hovered ship overlay.
   * @param {string} [options.hoverSequence] `Sequence` of the hovered ship overlay.
   * @param {{ text: string; position: Vector; width: number; height?: unknown; font?: string; justification?: string; pixelsBetweenLines?: number; centerVertically?: boolean; opacity?: number }} [options.title] Title.
   * @param {ShipSpecialtyItem[]} [options.items] Power-up rows.
   * @param {string} [options.font] `Text Font` of the overlay, when present.
   * @param {string} [options.frameToPreview] `Frame To Preview On`, when present.
   */
  constructor({
    background,
    hover,
    hoverScale = 1,
    hoverRotate = 0,
    hoverOpacity = 1,
    hoverSequence,
    title,
    items = [],
    font,
    frameToPreview,
  } = {}) {
    /** Panel image and its position. */
    this.background = background;
    /** Centre of the hovered ship icon. */
    this.hover = hover;
    /** `Scale` of the hovered ship overlay. */
    this.hoverScale = hoverScale;
    /** `Rotate` of the hovered ship overlay. */
    this.hoverRotate = hoverRotate;
    /** `Opacity` of the hovered ship overlay. */
    this.hoverOpacity = hoverOpacity;
    /** `Sequence` of the hovered ship overlay. */
    this.hoverSequence = hoverSequence;
    /** Title text and its box. */
    this.title = title;
    /** Power-up rows, in file order. */
    this.items = items;
    /** `CFrameOverlayOptions.Text Font`, when present. */
    this.font = font;
    /** `CFrameOverlayOptions.Frame To Preview On`, when present. */
    this.frameToPreview = frameToPreview;
  }

  /**
   * Reads the tooltip from its two overlays.
   *
   * @param {unknown} backgroundRaw `Interface/ShipSpecialtyBackgroundOverlay`.
   * @param {unknown} overlayRaw `Interface/ShipSpecialtyOverlay`.
   * @returns {ShipSpecialty} The tooltip.
   */
  static from(backgroundRaw, overlayRaw) {
    /** @type {{ image: string; position: Vector; opacity: number } | undefined} */
    let background;
    /** @type {Vector | undefined} */
    let hover;
    let hoverScale = 1;
    let hoverRotate = 0;
    let hoverOpacity = 1;
    /** @type {string | undefined} */
    let hoverSequence;
    /** @type {{ text: string; position: Vector; width: number; height?: unknown; font?: string; justification?: string; pixelsBetweenLines?: number; centerVertically?: boolean; opacity?: number } | undefined} */
    let title;
    /** @type {Map<number, { icon?: Vector; text?: Vector; iconScale?: number; iconRotate?: number; iconOpacity?: number; iconSequence?: string; textFont?: string; textJustification?: string; textPixelsBetweenLines?: number; textCenterVertically?: boolean; textOpacity?: number; textHeight?: unknown }>} */
    const rows = new Map();
    const backgroundRoot = readRoot(backgroundRaw);
    const overlayRoot = readRoot(overlayRaw);
    const fontSource = [overlayRoot?.['Text Font'], backgroundRoot?.['Text Font']].find(
      (value) => typeof value === 'string' && value.length > 0,
    );
    const font = typeof fontSource === 'string' ? fontSource : undefined;
    const frameSource = [
      overlayRoot?.['Frame To Preview On'],
      backgroundRoot?.['Frame To Preview On'],
    ].find((value) => typeof value === 'string' && value.length > 0);
    const frameToPreview = typeof frameSource === 'string' ? frameSource : undefined;

    for (const item of readItems(backgroundRaw)) {
      if (item === null || typeof item !== 'object') continue;
      if (typeof item.Image !== 'string' || item.Image.length === 0) continue;

      const position = readVector(item.Position);

      if (position !== undefined) {
        const opacity = Number(item.Opacity ?? 1);

        background = {
          image: item.Image,
          position,
          opacity: Number.isFinite(opacity) ? opacity : 1,
        };
      }
    }

    for (const item of readItems(overlayRaw)) {
      if (item === null || typeof item !== 'object') continue;

      const id = String(item.ID ?? '');
      const position = readVector(item.Position ?? item['Text Bounds Left']);

      if (id === 'HoverShip') {
        hover = position;
        hoverScale = Number.isFinite(Number(item.Scale)) ? Number(item.Scale) : 1;
        hoverRotate = Number.isFinite(Number(item.Rotate)) ? Number(item.Rotate) : 0;
        hoverOpacity = Number.isFinite(Number(item.Opacity)) ? Number(item.Opacity) : 1;
        hoverSequence =
          typeof item.Sequence === 'string' && item.Sequence.length > 0 ? item.Sequence : undefined;
        continue;
      }

      if (id === '' && typeof item['Text String'] === 'string' && position !== undefined) {
        title = {
          text: item['Text String'],
          position,
          width: Number(item['Text Bounds Width'] ?? 0),
          height: item['Text Bounds Height'],
          font: typeof item['Text Font'] === 'string' ? item['Text Font'] : undefined,
          justification: typeof item.Justification === 'string' ? item.Justification : undefined,
          pixelsBetweenLines: Number.isFinite(Number(item['Pixels Between Lines']))
            ? Number(item['Pixels Between Lines'])
            : undefined,
          centerVertically: Number(item.m_CenterVertically ?? 0) !== 0,
          opacity: Number.isFinite(Number(item.Opacity)) ? Number(item.Opacity) : 1,
        };
        continue;
      }

      const text = /^Item(\d+)Text$/.exec(id);
      if (text !== null && position !== undefined) {
        const index = Number(text[1]);

        rows.set(index, {
          ...rows.get(index),
          text: position,
          textFont: typeof item['Text Font'] === 'string' ? item['Text Font'] : undefined,
          textJustification:
            typeof item.Justification === 'string' ? item.Justification : undefined,
          textPixelsBetweenLines: Number.isFinite(Number(item['Pixels Between Lines']))
            ? Number(item['Pixels Between Lines'])
            : undefined,
          textCenterVertically: Number(item.m_CenterVertically ?? 0) !== 0,
          textOpacity: Number.isFinite(Number(item.Opacity)) ? Number(item.Opacity) : 1,
          textHeight: item['Text Bounds Height'],
        });
        continue;
      }

      const icon = /^Player1Item(\d+)Icon$/.exec(id);
      if (icon !== null && position !== undefined) {
        const index = Number(icon[1]);

        rows.set(index, {
          ...rows.get(index),
          icon: position,
          iconScale: Number.isFinite(Number(item.Scale)) ? Number(item.Scale) : 1,
          iconRotate: Number.isFinite(Number(item.Rotate)) ? Number(item.Rotate) : 0,
          iconOpacity: Number.isFinite(Number(item.Opacity)) ? Number(item.Opacity) : 1,
          iconSequence:
            typeof item.Sequence === 'string' && item.Sequence.length > 0
              ? item.Sequence
              : undefined,
        });
      }
    }

    const items = [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);

    return new ShipSpecialty({
      background,
      hover,
      hoverScale,
      hoverRotate,
      hoverOpacity,
      hoverSequence,
      title,
      items,
      font,
      frameToPreview,
    });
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
