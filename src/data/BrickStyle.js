/**
 * What a brick looks like and what it is worth.
 *
 * A `*.BrickStyleSheet` is the document the level editor paints with: the
 * sprite, the score, the sound and the plug-in a brick of that style starts
 * with. A round only stores the *name* of the style, so this is what turns
 * that name into something a renderer and a score can use.
 *
 * ```js
 * const style = BrickStyle.from(await dump.brickStyle('Common/Coin'));
 *
 * style.name;   // 'Coin Gold'
 * style.score;  // 250
 * style.isNone; // false
 * ```
 *
 * @module game/BrickStyle
 */

/**
 * One brick style.
 */
export class BrickStyle {
  /**
   * @param {Record<string, any>} raw Parsed `.BrickStyleSheet` document.
   * @param {string} [key] Path of the style, without the extension.
   */
  constructor(raw = {}, key = '') {
    /** Parsed document. */
    this.raw = raw;
    /** Path of the style, without the extension. */
    this.key = key;
  }

  /**
   * Reads a `.BrickStyleSheet`.
   *
   * @param {unknown} raw Parsed document.
   * @param {string} [key] Path of the style, without the extension.
   * @returns {BrickStyle} The style.
   */
  static from(raw, key = '') {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new BrickStyle({}, key);
    }

    return new BrickStyle(/** @type {Record<string, any>} */ (raw), key);
  }

  /**
   * Class the document declares, e.g. `CBrickStyleSheetCoin`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * Name the editor shows.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw.Name ?? this.key);
  }

  /**
   * Blurb the editor shows.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * Points a brick of this style is worth.
   *
   * @returns {number} The score.
   */
  get score() {
    return Number(this.raw.Score ?? 0);
  }

  /**
   * Whether this is the `!None` placeholder.
   *
   * A style with no document at all counts as the placeholder: a level that
   * names a style the dump does not have draws nothing, which is what `!None`
   * means.
   *
   * @returns {boolean} `true` for the empty style.
   */
  get isNone() {
    return this.key === '!None' || this.raw.Name === '!None' || this.raw.Name === undefined;
  }

  /**
   * The collision polygon, relative to the centre of the brick.
   *
   * @returns {Array<[number, number]>} The points, or an empty list.
   */
  get collision() {
    const flat = this.raw['Collision Poly'];
    if (!Array.isArray(flat)) return [];

    /** @type {Array<[number, number]>} */
    const points = [];

    for (let index = 0; index + 1 < flat.length; index += 2) {
      points.push([Number(flat[index]), Number(flat[index + 1])]);
    }

    return points;
  }

  /**
   * The tutorial the editor opens the first time the style is used.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get tutorial() {
    const value = String(this.raw['Hit Tutorial'] ?? '');

    return value === '!None' ? '' : value;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `BrickStyle(${this.name})`;
  }
}
