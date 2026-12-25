/**
 * The "My Stuff" screen: where the game draws the ship grid and the ball ring.
 *
 * The frame is `Interface/Main Menu`, and the overlay
 * `Interface/MyStuff/MyStuff` is what says where every selectable ship and
 * ball lives on it. Reading the markers here keeps the menu in sync with the
 * original game: moving a slot in the editor moves it in the client.
 *
 * ```js
 * const layout = MyStuff.from(raw);
 *
 * layout.ship;   // top-left corner of the selected ship preview
 * layout.ball;   // top-left corner of the selected ball preview
 * layout.ships;  // one slot per ship marker, in order
 * layout.balls;  // one slot per ball marker, in order
 * ```
 *
 * @module game/MyStuff
 */

import { Vector } from '#data/Vector.js';

/** Marker id of a ship slot, e.g. `S_00`. */
const SHIP_SLOT = /^S_(\d+)$/;
/** Marker id of a ball slot, e.g. `B_00`. */
const BALL_SLOT = /^B_(\d+)$/;

/**
 * One selectable slot of the screen.
 *
 * @typedef {object} MyStuffSlot
 * @property {string} id Marker id, e.g. `S_00`.
 * @property {Vector} position Top-left corner, in frame pixels.
 * @property {Vector} size Width and height, in frame pixels.
 * @property {string} title Overlay `Title`, when present.
 * @property {string} toolTip Overlay `Tool Tip`, when present.
 * @property {boolean} sizeAutomatically `Size Automatically` flag.
 * @property {number} opacity Overlay `Opacity`.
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
 * Reads a `[x, y]` pair from the overlay.
 *
 * @param {unknown} value Raw value.
 * @returns {Vector | undefined} The pair, when it is one.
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
 * The layout of the "My Stuff" screen.
 */
export class MyStuff {
  /**
   * @param {object} [options] Layout values.
   * @param {Vector} [options.ball] Top-left corner of the selected ball preview.
   * @param {Vector} [options.ship] Top-left corner of the selected ship preview.
   * @param {MyStuffSlot[]} [options.ships] Ship slots, in marker order.
   * @param {MyStuffSlot[]} [options.balls] Ball slots, in marker order.
   * @param {string} [options.font] `Text Font` of the overlay, when present.
   */
  constructor({ ball, ship, ships = [], balls = [], font } = {}) {
    /** Top-left corner of the selected ball preview, when the dump has one. */
    this.ball = ball;
    /** Top-left corner of the selected ship preview, when the dump has one. */
    this.ship = ship;
    /** Ship slots, ordered by their numeric suffix. */
    this.ships = ships;
    /** Ball slots, ordered by their numeric suffix. */
    this.balls = balls;
    /** `CFrameOverlayOptions.Text Font`, when present. */
    this.font = font;
  }

  /**
   * Reads the layout from the overlay document.
   *
   * @param {unknown} raw Parsed `Interface/MyStuff/MyStuff` document.
   * @returns {MyStuff} The layout, empty when the document is missing.
   */
  static from(raw) {
    /** @type {Vector | undefined} */
    let ball;
    /** @type {Vector | undefined} */
    let ship;
    /** @type {MyStuffSlot[]} */
    const ships = [];
    /** @type {MyStuffSlot[]} */
    const balls = [];
    const root = readRoot(raw);
    const font =
      typeof root?.['Text Font'] === 'string' && root['Text Font'].length > 0
        ? root['Text Font']
        : undefined;

    for (const item of readItems(raw)) {
      if (item === null || typeof item !== 'object') continue;

      const id = String(item.ID ?? '');
      const position = readVector(item.Position);

      if (position === undefined) continue;

      if (id === 'BALL') {
        ball = position;
        continue;
      }

      if (id === 'SHIP') {
        ship = position;
        continue;
      }

      const size = readVector(item.Size) ?? new Vector();
      const opacity = Number(item.Opacity ?? 1);
      const slot = {
        id,
        position,
        size,
        title: typeof item.Title === 'string' ? item.Title : '',
        toolTip: typeof item['Tool Tip'] === 'string' ? item['Tool Tip'] : '',
        sizeAutomatically: Number(item['Size Automatically'] ?? 0) !== 0,
        opacity: Number.isFinite(opacity) ? opacity : 1,
      };

      if (SHIP_SLOT.test(id)) ships.push(slot);
      else if (BALL_SLOT.test(id)) balls.push(slot);
    }

    /** @param {MyStuffSlot} a First slot. @param {MyStuffSlot} b Second slot. */
    const byId = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });

    return new MyStuff({
      ball,
      ship,
      ships: ships.sort(byId),
      balls: balls.sort(byId),
      font,
    });
  }

  /**
   * Looks a slot up by marker id.
   *
   * @param {string} id Marker id, e.g. `B_03`.
   * @returns {MyStuffSlot | undefined} The slot, when the dump has one.
   */
  slot(id) {
    return [...this.ships, ...this.balls].find((candidate) => candidate.id === id);
  }

  /**
   * Whether the dump has no slot at all.
   *
   * @returns {boolean} `true` when there is nothing to draw.
   */
  get isEmpty() {
    return this.ships.length === 0 && this.balls.length === 0;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `MyStuff(${this.ships.length} ship(s), ${this.balls.length} ball(s))`;
  }
}
