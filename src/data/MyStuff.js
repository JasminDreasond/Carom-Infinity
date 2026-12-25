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
 * The `BALL`/`SHIP` sequence overlay of the screen.
 *
 * @typedef {object} MyStuffSequenceOverlay
 * @property {Vector} position Top-left corner, in frame pixels.
 * @property {string} sequence Sequence the editor stored in the overlay.
 * @property {number} scale `Scale` of the preview.
 * @property {number} rotate `Rotate` of the preview, in degrees.
 * @property {number} opacity `Opacity` of the preview.
 * @property {string} toolTip `Tool Tip` of the preview.
 */

/**
 * One `CFrameOverlayButton` of the screen.
 *
 * @typedef {object} MyStuffButton
 * @property {string} id Button id, e.g. `Continue`.
 * @property {string} title Visible label.
 * @property {string} toolTip Tooltip text.
 * @property {Vector} position Top-left corner, in frame pixels.
 * @property {Vector} size Width and height, in frame pixels.
 * @property {Vector} maximumSize `Maximum Size` of the button.
 * @property {number} opacity Overlay `Opacity`.
 * @property {boolean} sizeAutomatically `Size Automatically` flag.
 * @property {boolean} toggleable `Is A Toggleable Check Box` flag.
 * @property {string} normalImage `Normal Image` path.
 * @property {string} hoverImage `Hover Image` path.
 * @property {string} pressedImage `Pressed Image` path.
 * @property {string} skinTheme `Skin Theme` path.
 * @property {string} hotSpotJustification `Hot Spot Justification`.
 * @property {string} textJustification `Text Justification`.
 * @property {boolean} getPositionFromImages `Get Position From Images` flag.
 */

/**
 * Reads a finite number, falling back when the value is missing or invalid.
 *
 * @param {unknown} value Raw value.
 * @param {number} fallback Fallback value.
 * @returns {number} The number.
 */
function readNumber(value, fallback) {
  const number = Number(value);

  return Number.isFinite(number) ? number : fallback;
}

/**
 * Reads a string, falling back when the value is missing.
 *
 * @param {unknown} value Raw value.
 * @returns {string} The string.
 */
function readString(value) {
  return typeof value === 'string' ? value : '';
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
   * @param {MyStuffSequenceOverlay} [options.ballOverlay] Full `BALL` overlay.
   * @param {MyStuffSequenceOverlay} [options.shipOverlay] Full `SHIP` overlay.
   * @param {MyStuffSlot[]} [options.ships] Ship slots, in marker order.
   * @param {MyStuffSlot[]} [options.balls] Ball slots, in marker order.
   * @param {MyStuffButton[]} [options.buttons] Overlay buttons, in file order.
   * @param {string} [options.font] `Text Font` of the overlay, when present.
   * @param {string} [options.frameToPreview] `Frame To Preview On`, when present.
   */
  constructor({
    ball,
    ship,
    ballOverlay,
    shipOverlay,
    ships = [],
    balls = [],
    buttons = [],
    font,
    frameToPreview,
  } = {}) {
    /** Top-left corner of the selected ball preview, when the dump has one. */
    this.ball = ball;
    /** Top-left corner of the selected ship preview, when the dump has one. */
    this.ship = ship;
    /** Full `BALL` overlay, including scale/rotation/opacity/sequence. */
    this.ballOverlay = ballOverlay;
    /** Full `SHIP` overlay, including scale/rotation/opacity/sequence. */
    this.shipOverlay = shipOverlay;
    /** Ship slots, ordered by their numeric suffix. */
    this.ships = ships;
    /** Ball slots, ordered by their numeric suffix. */
    this.balls = balls;
    /** Overlay buttons, in file order. */
    this.buttons = buttons;
    /** `CFrameOverlayOptions.Text Font`, when present. */
    this.font = font;
    /** `CFrameOverlayOptions.Frame To Preview On`, when present. */
    this.frameToPreview = frameToPreview;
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
    /** @type {MyStuffSequenceOverlay | undefined} */
    let ballOverlay;
    /** @type {MyStuffSequenceOverlay | undefined} */
    let shipOverlay;
    /** @type {MyStuffSlot[]} */
    const ships = [];
    /** @type {MyStuffSlot[]} */
    const balls = [];
    /** @type {MyStuffButton[]} */
    const buttons = [];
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

      const id = String(item.ID ?? '');
      const position = readVector(item.Position);

      if (position === undefined) continue;

      const opacity = readNumber(item.Opacity, 1);
      const toolTip = readString(item['Tool Tip']);

      if (id === 'BALL' || id === 'SHIP') {
        const overlay = {
          position,
          sequence: readString(item.Sequence),
          scale: readNumber(item.Scale, 1),
          rotate: readNumber(item.Rotate, 0),
          opacity,
          toolTip,
        };

        if (id === 'BALL') {
          ball = position;
          ballOverlay = overlay;
        } else {
          ship = position;
          shipOverlay = overlay;
        }
        continue;
      }

      if (item.__class__ === 'CFrameOverlayButton') {
        buttons.push({
          id,
          title: readString(item.Title),
          toolTip,
          position,
          size: readVector(item.Size) ?? new Vector(),
          maximumSize: readVector(item['Maximum Size']) ?? new Vector(),
          opacity,
          sizeAutomatically: Number(item['Size Automatically'] ?? 0) !== 0,
          toggleable: Number(item['Is A Toggleable Check Box'] ?? 0) !== 0,
          normalImage: readString(item['Normal Image']),
          hoverImage: readString(item['Hover Image']),
          pressedImage: readString(item['Pressed Image']),
          skinTheme: readString(item['Skin Theme']),
          hotSpotJustification: readString(item['Hot Spot Justification']),
          textJustification: readString(item['Text Justification']),
          getPositionFromImages: Number(item['Get Position From Images'] ?? 0) !== 0,
        });
        continue;
      }

      const size = readVector(item.Size) ?? new Vector();
      const slot = {
        id,
        position,
        size,
        title: readString(item.Title),
        toolTip,
        sizeAutomatically: Number(item['Size Automatically'] ?? 0) !== 0,
        opacity,
      };

      if (SHIP_SLOT.test(id)) ships.push(slot);
      else if (BALL_SLOT.test(id)) balls.push(slot);
    }

    /** @param {MyStuffSlot} a First slot. @param {MyStuffSlot} b Second slot. */
    const byId = (a, b) => a.id.localeCompare(b.id, undefined, { numeric: true });

    return new MyStuff({
      ball,
      ship,
      ballOverlay,
      shipOverlay,
      ships: ships.sort(byId),
      balls: balls.sort(byId),
      buttons,
      font,
      frameToPreview,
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
