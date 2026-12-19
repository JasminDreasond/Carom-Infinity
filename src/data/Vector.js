/**
 * A point (or a vector) on the 800x600 board.
 *
 * The game stores a position as a two-element array (`[x, y]`) because that is
 * what the serialiser writes; everything in `src/data` speaks `Vector` and
 * converts at the boundary. The origin is the top-left corner and `y` grows
 * downwards, which matches the file format.
 *
 * ```js
 * const origin = new Vector(0, 0);
 * const corner = new Vector(800, 600);
 * Vector.distance(origin, corner); // 1000
 * ```
 */
export class Vector {
  /**
   * @param {number} x Horizontal offset from the left edge, in pixels.
   * @param {number} y Vertical offset from the top edge, in pixels.
   */
  constructor(x = 0, y = 0) {
    /** Horizontal offset from the left edge, in pixels. */
    this.x = x;
    /** Vertical offset from the top edge, in pixels. */
    this.y = y;
  }

  /**
   * Reads a `[x, y]` pair from the file format.
   *
   * @param {unknown} value Value to read.
   * @param {Vector} [fallback] Value returned when `value` is not a pair.
   * @returns {Vector} The point.
   */
  static from(value, fallback = new Vector()) {
    if (!Array.isArray(value) || value.length < 2) return fallback;
    if (typeof value[0] !== 'number' || typeof value[1] !== 'number') return fallback;

    return new Vector(value[0], value[1]);
  }

  /**
   * The euclidean distance between two points.
   *
   * @param {Vector} a First point.
   * @param {Vector} b Second point.
   * @returns {number} The distance, in pixels.
   */
  static distance(a, b) {
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  /**
   * @param {Vector} other Point to move to.
   * @returns {Vector} A new point at `other`.
   */
  to(other) {
    return new Vector(other.x, other.y);
  }

  /**
   * @param {Vector} other Point to measure.
   * @returns {number} The distance between the two points, in pixels.
   */
  distanceTo(other) {
    return Vector.distance(this, other);
  }

  /**
   * @param {Vector} offset Offset to apply.
   * @returns {Vector} A new point moved by `offset`.
   */
  add(offset) {
    return new Vector(this.x + offset.x, this.y + offset.y);
  }

  /**
   * @returns {Vector} A copy of the point.
   */
  clone() {
    return new Vector(this.x, this.y);
  }

  /**
   * @returns {[number, number]} The `[x, y]` pair the serialiser writes.
   */
  toJSON() {
    return [this.x, this.y];
  }

  /**
   * @returns {string} `(x, y)`, for logs and error messages.
   */
  toString() {
    return `(${this.x}, ${this.y})`;
  }
}

/**
 * The playable area of a round.
 *
 * The board is fixed: the editor draws on an 800x600 canvas (the decoration
 * set can be larger, see `DecorationSet`), and the scoreboard covers the top
 * of the screen. A brick may sit outside it — that is how a level hides
 * something until it moves it in.
 */
export const BOARD = Object.freeze({
  /** Width of the playable area, in pixels. */
  width: 800,
  /** Height of the playable area, in pixels. */
  height: 600,
});

/**
 * The board as a `Vector`, for the code that would rather not repeat itself.
 */
export const BOARD_SIZE = Object.freeze(new Vector(BOARD.width, BOARD.height));
