/**
 * The decorative images the game draws over the main menu frame.
 *
 * `Interface/Main Menu.foo` is the overlay that goes with
 * `Interface/Main Menu.png`: today it places the ship shield below the ball
 * ring. Reading it here keeps the client in sync with the frame art.
 *
 * @module game/MainMenu
 */

import { Vector } from '#data/Vector.js';

/**
 * One image drawn over the main menu frame.
 *
 * @typedef {object} MainMenuImage
 * @property {string} image Path below `Resources/`, without the extension.
 * @property {Vector} position Top-left corner, in frame pixels.
 * @property {number} opacity Overlay opacity (`CFrameOverlayFrameOverlay.Opacity`).
 */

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
 * The main menu overlay.
 */
export class MainMenu {
  /**
   * @param {MainMenuImage[]} [images] Images in draw order.
   * @param {string} [font] `Text Font` of the overlay, when present.
   * @param {string} [frameToPreview] `Frame To Preview On`, when present.
   */
  constructor(images = [], font, frameToPreview) {
    /** Images in draw order. */
    this.images = images;
    /** `CFrameOverlayOptions.Text Font`, when present. */
    this.font = font;
    /** `CFrameOverlayOptions.Frame To Preview On`, when present. */
    this.frameToPreview = frameToPreview;
  }

  /**
   * Reads the overlay document.
   *
   * @param {unknown} raw Parsed `Interface/Main Menu` document.
   * @returns {MainMenu} The overlay, empty when the document is missing.
   */
  static from(raw) {
    /** @type {MainMenuImage[]} */
    const images = [];
    const root = readRoot(raw);
    const font =
      typeof root?.['Text Font'] === 'string' && root['Text Font'].length > 0
        ? root['Text Font']
        : undefined;
    const frameToPreview =
      typeof root?.['Frame To Preview On'] === 'string' && root['Frame To Preview On'].length > 0
        ? root['Frame To Preview On']
        : undefined;

    for (const item of readItems(raw)) {
      if (item === null || typeof item !== 'object') continue;
      if (typeof item.Image !== 'string' || item.Image.length === 0) continue;
      if (!Array.isArray(item.Position) || item.Position.length < 2) continue;

      const x = Number(item.Position[0]);
      const y = Number(item.Position[1]);

      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

      const opacity = Number(item.Opacity ?? 1);

      images.push({
        image: item.Image,
        position: new Vector(x, y),
        opacity: Number.isFinite(opacity) ? opacity : 1,
      });
    }

    return new MainMenu(images, font, frameToPreview);
  }

  /**
   * Whether the overlay has no image.
   *
   * @returns {boolean} `true` when there is nothing to draw.
   */
  get isEmpty() {
    return this.images.length === 0;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `MainMenu(${this.images.length} image(s))`;
  }
}
