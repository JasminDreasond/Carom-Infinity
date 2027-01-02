import { BrickPlugIn } from '#data/BrickPlugIn.js';
import { Vector } from '#data/Vector.js';

/**
 * Reports whether a raw node is a brick.
 *
 * The editor treats everything as a brick, and it says so in the document
 * itself: a brick is the only node that carries a `Brick Position` and a
 * `Style Sheet`. Asking the node is more accurate than keeping a list of the
 * 31 classes the retail game happens to ship — a mod that adds one still
 * works, and the list cannot go stale.
 *
 * @param {unknown} value Value to test.
 * @returns {value is LevelBrick} `true` when `value` is a brick.
 */
export function isBrick(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;

  const node = /** @type {Record<string, unknown>} */ (value);

  return Array.isArray(node['Brick Position']) && typeof node['Style Sheet'] === 'string';
}

/**
 * One object of a round.
 *
 * A `Brick` is a **view** over the parsed tree: it never copies, so mutating
 * {@link Brick.raw} is how you edit the level and {@link BrickLayout.toJSON}
 * writes the result back byte-for-byte.
 *
 * ```js
 * const wall = layout.find('Wall');
 * wall.moveTo(new Vector(400, 300));
 * wall.scale = 2;
 * ```
 */
export class Brick {
  /**
   * @param {LevelBrick} raw Parsed node, as it appears in the file.
   * @param {import('#data/BrickLayout.js').BrickLayout} [layout] Round the brick belongs to.
   */
  constructor(raw, layout) {
    /** Parsed node. Mutate it to change the level. */
    this.raw = raw;
    /** Round the brick belongs to, when it was read from one. */
    this.layout = layout;
    /** Local variables, filled in by the script that runs on this brick. */
    this.variables = new Map();
    /** Position the brick was placed at, before any script moved it. */
    this.startPosition = this.position.clone();
    /** Whether the brick is currently visible. */
    this.visible = true;
  }

  /**
   * The class the file declares, e.g. `CBrickNormal`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * Name scripts use to point at this brick.
   *
   * @returns {string} The name, or an empty string when the brick is anonymous.
   */
  get name() {
    const name = this.raw.Name;

    return name === undefined || name === null ? '' : String(name);
  }

  /**
   * Renames the brick.
   *
   * @param {string} value New name.
   * @returns {this} The brick, for chaining.
   */
  rename(value) {
    this.raw.Name = value;

    if (this.layout !== undefined) this.layout.index = null;

    return this;
  }

  /**
   * Position inside the 800x600 board, in pixels.
   *
   * @returns {Vector} A copy of the position.
   */
  get position() {
    return Vector.from(this.raw['Brick Position']);
  }

  /**
   * Moves the brick.
   *
   * @param {Vector} position New position.
   * @returns {this} The brick, for chaining.
   */
  moveTo(position) {
    this.raw['Brick Position'] = [position.x, position.y];

    return this;
  }

  /**
   * Sprite sheet of the brick, relative to `Resources/Bricks/`.
   *
   * @returns {string} The style sheet path.
   */
  get style() {
    return String(this.raw['Style Sheet'] ?? '');
  }

  /**
   * Horizontal scale, `1` being the natural size.
   *
   * @returns {number} The scale.
   */
  get scaleX() {
    return Number(this.raw['Scale X'] ?? 1);
  }

  /**
   * Vertical scale, `1` being the natural size.
   *
   * @returns {number} The scale.
   */
  get scaleY() {
    return Number(this.raw['Scale Y'] ?? 1);
  }

  /**
   * Rotation, in degrees.
   *
   * @returns {number} The rotation.
   */
  get rotation() {
    return Number(this.raw.Rotate ?? 0);
  }

  /**
   * `[r, g, b]` tint applied to the sprite sheet.
   *
   * @returns {[number, number, number]} The tint.
   */
  get tint() {
    const tint = this.raw.Tint;

    return Array.isArray(tint) && tint.length >= 3
      ? [Number(tint[0]), Number(tint[1]), Number(tint[2])]
      : [255, 255, 255];
  }

  /**
   * Whether the player may destroy the brick by ramming it.
   *
   * @returns {boolean} `true` when the ship breaks it.
   */
  get isBreakableByShip() {
    return Number(this.raw['Should Be Destroyed If Hit By Player Ship'] ?? 0) !== 0;
  }

  /**
   * Whether the brick layer places it when the round starts.
   *
   * A brick the layer skips is spawned by a script instead, which is how a
   * level hides something until it is needed. The editor only writes the field
   * when it is turned *off*, so an absent field means "placed".
   *
   * @returns {boolean} `true` when the brick is placed at the start.
   */
  get isSpawnedByBrickLayer() {
    const flag = this.raw['Spawned by Brick Layer'];

    return flag === undefined || Number(flag) !== 0;
  }

  /**
   * Whether the player has to destroy this brick to clear the round.
   *
   * Position markers, path polygons and optional bricks are helpers the editor
   * draws on top of the level; everything else the brick layer places is a
   * target.
   *
   * @returns {boolean} `true` when the brick counts towards the goal.
   */
  get isRequired() {
    if (!this.isSpawnedByBrickLayer) return false;

    return !['CBrickPositionMarker', 'CBrickPathPolygon', 'CBrickOptional'].includes(this.type);
  }

  /**
   * Reads a local variable.
   *
   * @param {string} name Variable to read.
   * @returns {number} The value, or `0` when it was never set.
   */
  variable(name) {
    return this.variables.get(name) ?? 0;
  }

  /**
   * Writes a local variable.
   *
   * @param {string} name Variable to write.
   * @param {number} value New value.
   * @returns {this} The brick, for chaining.
   */
  setVariable(name, value) {
    this.variables.set(name, value);

    return this;
  }

  /**
   * The behaviour tree attached to the brick, when it has one.
   *
   * @returns {BrickPlugIn | undefined} The tree.
   */
  get plugins() {
    const raw = this.raw.PlugIns;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

    return new BrickPlugIn(/** @type {ReflexiveObject} */ (raw), this);
  }

  /**
   * @returns {string} A short description, for logs and `describe()`.
   */
  toString() {
    const name = this.name.length > 0 ? ` "${this.name}"` : '';

    return `${this.type}${name} at ${this.position}`;
  }
}
