/**
 * What a gun fires.
 *
 * A `CShot*` node is not a table in this file: it is the `Shot Type` the
 * `.PowerUp` document carries, and the dump has one per weapon. What lives
 * here is the reader, plus the direction the shot leaves in.
 *
 * ```js
 * const shot = Projectile.from(powerUp.shot);
 *
 * shot.type;   // 'CShotGunLaser'
 * shot.speed;  // 500
 * ```
 *
 * @module game/Projectile
 */

/**
 * One projectile.
 */
export class Projectile {
  /**
   * @param {Record<string, any>} raw Parsed `CShot*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a `CShot*` node.
   *
   * @param {unknown} raw Parsed node.
   * @returns {Projectile | undefined} The projectile, when `raw` is one.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

    const candidate = /** @type {Record<string, any>} */ (raw);
    const node =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    return new Projectile(node);
  }

  /**
   * Class the document declares, e.g. `CShotGunLaser`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * Sprite sequence of the shot.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get sequence() {
    return String(this.raw['Shot Sequence'] ?? '');
  }

  /**
   * Speed of the shot, in board units per second.
   *
   * @returns {number} The speed, or `0` when the document does not say.
   */
  get speed() {
    return Number(this.raw['Shot Speed'] ?? 0);
  }

  /**
   * Whether the shot can hit the ball.
   *
   * @returns {boolean} `true` when it can.
   */
  get hitsBall() {
    return Number(this.raw['Shots Hit Ball'] ?? 0) !== 0;
  }

  /**
   * Particle generator emitted by the shot.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get thrustParticles() {
    return String(this.raw['Thrust Particles'] ?? '');
  }

  /**
   * Acceleration of a homing shot.
   *
   * @returns {number} The acceleration.
   */
  get acceleration() {
    return Number(this.raw.Acceleration ?? 0);
  }

  /**
   * Friction of a homing shot.
   *
   * @returns {number} The friction.
   */
  get friction() {
    return Number(this.raw.Friction ?? 0);
  }

  /**
   * Turn speed of a homing shot, in radians per second.
   *
   * @returns {number} The turn speed.
   */
  get turnSpeed() {
    return Number(this.raw['Turn Speed'] ?? 0);
  }

  /**
   * Maximum width of a nuclear beam explosion.
   *
   * @returns {number} The width, in pixels.
   */
  get maxExplodeWidth() {
    return Number(this.raw['Max Explode Width'] ?? 0);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Projectile(${this.type})`;
  }
}

/**
 * Reads the direction a `CProjectileAngle*` node points at.
 *
 * @param {Record<string, any> | undefined} node Angle node.
 * @param {{ angle?: number; target?: { x: number; y: number }; origin?: { x: number; y: number } }} [state]
 *   Current angle, target and origin, for the strategies that need them.
 * @returns {number} The angle, in degrees, `0` being straight up.
 */
export function projectileAngle(node, state = {}) {
  switch (node?.__class__) {
    case 'CProjectileAngleAbsoluteAngle':
      return Number(node.Angle ?? 0);

    case 'CProjectileAngleTowardsTarget': {
      if (state.origin === undefined || state.target === undefined) return state.angle ?? 0;

      const dx = state.target.x - state.origin.x;
      const dy = state.target.y - state.origin.y;

      return (Math.atan2(dx, -dy) * 180) / Math.PI;
    }

    case 'CProjectileAngleCurrentAngle':
    default:
      return state.angle ?? 0;
  }
}
