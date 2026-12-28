import { FrameSelector } from '#data/FrameSelector.js';
import { Vector } from '#data/Vector.js';

/**
 * What a round draws behind the bricks.
 *
 * A `CDecorationSet` is a flat list of vector shapes, bitmap decals and groups
 * of both, drawn back to front before the bricks. The set is authored against
 * a canvas that is at least 800x600; anything outside it is how a level hides
 * something until it moves it in.
 *
 * ```js
 * const scenery = Scenery.from(round.raw.DecorationSet);
 * scenery.decals.length;  // every bitmap the background draws
 * scenery.size;           // the authored canvas
 * ```
 *
 * @module game/Scenery
 */
export class Scenery {
  /**
   * @param {DecorationSet} [raw] Parsed `CDecorationSet` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads the decoration set of a round.
   *
   * @param {unknown} raw Parsed `CDecorationSet` node, or a string.
   * @returns {Scenery} The scenery, empty when the round has none.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Scenery();

    return new Scenery(/** @type {DecorationSet} */ (raw));
  }

  /**
   * Every decoration, with the groups flattened.
   *
   * @returns {Decoration[]} The decorations, in draw order.
   */
  get decorations() {
    return flatten(this.raw.Decorations?.Decoration);
  }

  /**
   * The vector shapes.
   *
   * @returns {Decoration[]} The shapes, in draw order.
   */
  get shapes() {
    return this.decorations.filter((item) => item.__class__ === 'CDecorationShape');
  }

  /**
   * The bitmap decals.
   *
   * @returns {Decal[]} The decals, in draw order.
   */
  get decals() {
    return /** @type {Decal[]} */ (this.decorations.filter((item) => item.__class__ === 'CDecal'));
  }

  /**
   * The canvas the set was authored against.
   *
   * @returns {Vector} The size, `800x600` when the round does not say.
   */
  get size() {
    return Vector.from(this.raw.Size, new Vector(800, 600));
  }

  /**
   * Whether the round draws nothing behind the bricks.
   *
   * @returns {boolean} `true` when there is no decoration.
   */
  get isEmpty() {
    return this.decorations.length === 0;
  }

  /**
   * The frame a decal draws.
   *
   * @param {Decal} decal Decoration to read.
   * @returns {FrameSelector | undefined} The selector, when the decal has one.
   */
  static frameOf(decal) {
    return FrameSelector.from(decal['Image Source']);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Scenery(${this.shapes.length} shapes, ${this.decals.length} decals)`;
  }
}

/**
 * Flattens the `CDecorationGroup` nodes into a single draw order.
 *
 * @param {Decoration | string | Array<Decoration | string> | undefined} node Decoration list to flatten.
 * @returns {Decoration[]} The decorations, in draw order.
 */
function flatten(node) {
  if (node === undefined) return [];

  const list = Array.isArray(node) ? node : [node];
  /** @type {Decoration[]} */
  const out = [];

  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;

    if (item.__class__ === 'CDecorationGroup') {
      const group = /** @type {DecorationGroup} */ (item);
      out.push(...flatten(group['Decoration Group']?.['Grouped Decoration']));
      continue;
    }

    out.push(item);
  }

  return out;
}
