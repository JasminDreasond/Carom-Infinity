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
   * @param {ReflexiveObject} raw Parsed `.BrickStyleSheet` document.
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

    return new BrickStyle(/** @type {ReflexiveObject} */ (raw), key);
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
   * Speed multiplier of a `CBrickSpeedChange` style.
   *
   * @returns {number | undefined} The multiplier, when the style declares one.
   */
  get multiplier() {
    const value = Number(this.raw.Multiplier);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Sound played when the brick is hit.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get sound() {
    return String(this.raw.Sound ?? '');
  }

  /**
   * Particle generator attached to the ball when the brick is hit.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get particle() {
    return String(this.raw['Particle Gen To Give To Ball'] ?? '');
  }

  /**
   * Particle generator shown when the brick is activated.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get activationParticle() {
    return String(this.raw['Activation Particle Gen'] ?? '');
  }

  /**
   * Behaviour of the top edge of a multi-hit brick.
   *
   * @returns {string} The edge type, or an empty string.
   */
  get top() {
    return String(this.raw.Top ?? '');
  }

  /**
   * Behaviour of the bottom edge of a multi-hit brick.
   *
   * @returns {string} The edge type, or an empty string.
   */
  get bottom() {
    return String(this.raw.Bottom ?? '');
  }

  /**
   * Behaviour of the left edge of a multi-hit brick.
   *
   * @returns {string} The edge type, or an empty string.
   */
  get left() {
    return String(this.raw.Left ?? '');
  }

  /**
   * Behaviour of the right edge of a multi-hit brick.
   *
   * @returns {string} The edge type, or an empty string.
   */
  get right() {
    return String(this.raw.Right ?? '');
  }

  /**
   * Group name shared by the two ends of a teleporter.
   *
   * @returns {string} The group, or an empty string when the style is not a teleporter.
   */
  get teleporterGroup() {
    return String(this.raw['Teleporter Group Name'] ?? '');
  }

  /**
   * Whether a teleporter is an entrance or an exit.
   *
   * @returns {string} `Entrance`, `Exit`, or an empty string.
   */
  get teleporterType() {
    return String(this.raw.Type ?? '');
  }

  /**
   * Sound played when a ball uses a teleporter.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get teleportSound() {
    return String(this.raw['Teleport Sound'] ?? '');
  }

  /**
   * Particle generator shown when a ball uses a teleporter.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get teleportParticle() {
    return String(this.raw['Teleport Particle Gen'] ?? '');
  }

  /**
   * Whether a coin is the gold variant.
   *
   * @returns {boolean} `true` for a gold coin.
   */
  get isGold() {
    return Number(this.raw['Is Gold'] ?? 0) !== 0;
  }

  /**
   * Number of coins a round with this style contains.
   *
   * @returns {number} The count, or `0` when the style is not a coin.
   */
  get coinsPerLevel() {
    return Number(this.raw['Coins Per Level'] ?? 0) || 0;
  }

  /**
   * Sound played when a coin is picked up.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get pickupSound() {
    return String(this.raw['Pickup Sound'] ?? '');
  }

  /**
   * Particle generator shown when a coin is picked up.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get pickupParticle() {
    return String(this.raw['Pickup Particle Gen'] ?? '');
  }

  /**
   * Horizontal radius of a concussion brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not a concussion.
   */
  get concussionX() {
    return Number(this.raw['Concussion X Radius'] ?? 0) || 0;
  }

  /**
   * Vertical radius of a concussion brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not a concussion.
   */
  get concussionY() {
    return Number(this.raw['Concussion Y Radius'] ?? 0) || 0;
  }

  /**
   * Delay before a concussion wave starts, in seconds.
   *
   * @returns {number} The delay.
   */
  get concussionDelay() {
    return Number(this.raw['Concussion Delay'] ?? 0) || 0;
  }

  /**
   * Push applied at the centre of a concussion wave.
   *
   * @returns {number} The force.
   */
  get forceAtWaveCenter() {
    return Number(this.raw['Force at Wave Center'] ?? 0) || 0;
  }

  /**
   * Push applied at the edge of a concussion wave.
   *
   * @returns {number} The force.
   */
  get forceAtWaveEdge() {
    return Number(this.raw['Force at Wave Edge'] ?? 0) || 0;
  }

  /**
   * Sound played when a nudge brick is hit.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get nudgeSound() {
    return String(this.raw['Nudge Sound'] ?? '');
  }

  /**
   * Direction a rail brick moves in.
   *
   * @returns {string} The direction name.
   */
  get moveDirection() {
    return String(this.raw['Move Direction'] ?? '');
  }

  /**
   * Sound played when a rail brick starts moving.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get moveSound() {
    return String(this.raw['Start Move Sound'] ?? '');
  }

  /**
   * Number of balls a ball factory generates.
   *
   * @returns {number | undefined} The count, when the style declares one.
   */
  get ballsToGenerate() {
    const value = Number(this.raw['Number of Balls to Generate']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Sound played when a factory generates something.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get generateSound() {
    return String(this.raw['Generate Sound'] ?? '');
  }

  /**
   * Horizontal radius of a change-area brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not a change area.
   */
  get changeX() {
    return Number(this.raw['Change X Radius'] ?? 0) || 0;
  }

  /**
   * Vertical radius of a change-area brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not a change area.
   */
  get changeY() {
    return Number(this.raw['Change Y Radius'] ?? 0) || 0;
  }

  /**
   * Horizontal radius of an exploding brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not an exploder.
   */
  get explosionX() {
    return Number(this.raw['Explosion X Radius'] ?? 0) || 0;
  }

  /**
   * Vertical radius of an exploding brick, in pixels.
   *
   * @returns {number} The radius, or `0` when the style is not an exploder.
   */
  get explosionY() {
    return Number(this.raw['Explosion Y Radius'] ?? 0) || 0;
  }

  /**
   * Seconds an exploding brick waits before exploding.
   *
   * @returns {number} The delay in seconds.
   */
  get explosionDelay() {
    return Number(this.raw['Explosion Delay'] ?? 0) || 0;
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
