import { Random } from '#data/Random.js';

/**
 * The power-ups, read from the dump.
 *
 * A power-up is not a table in this file: it is a `.PowerUp` document the
 * builder decoded, and the game ships 32 of them. What lives here is the
 * *reader* — the class that turns one document into something the engine can
 * ask questions about — and the catalogue that holds them.
 *
 * ```js
 * const catalogue = PowerUpCatalogue.from(dump);
 * const fire = catalogue.get('Fire Ball');
 *
 * fire.kind;     // 'ball'
 * fire.plugin;   // { __class__: 'CBallPlugInFireBall', ... }
 * fire.breaks;   // true
 * ```
 *
 * The class vocabulary is:
 *
 * - `CPowerUpBase` is the base class every `.PowerUp` derives from.
 * - `CPowerUpAddPlugInToBall` attaches a `CBallPlugIn*` to every ball.
 * - `CPowerUpAddAccessoryToShip` mounts a `CAccessory*` on the ship.
 * - `CPowerUpDischargeableBall` is the charged variant of a ball plug-in.
 * - `CPowerUpBomb`, `CPowerUpFreeze`, `CPowerUpFast`, `CPowerUpSlow`,
 *   `CPowerUpSmallBall`, `CPowerUpSplitBall`, `CPowerUpExtraBall`,
 *   `CPowerUpBallCatcher`, `CPowerUpExpandPaddle`, `CPowerUpShrinkPaddle`,
 *   `CPowerUpSaftyBumper`, `CPowerUpNuclearBeam`, `CPowerUpProbe`,
 *   `CPowerUpShipHelper`, `CPowerUpShipSpecialty`, `CPowerUpNormalBall` and
 *   `CPowerUpNormalShip` are the concrete behaviours.
 *
 * @module game/PowerUp
 */

/**
 * How a power-up behaves once it is picked up.
 *
 * The game does not store this: it has one class per power-up. The category
 * is derived from the class the document declares, which is the one piece of
 * behaviour a reader has to add to the data.
 *
 * - `ball` — attaches a `CBallPlugIn*` to every ball.
 * - `ship` — mounts a `CAccessory*` on the ship.
 * - `paddle` — resizes the paddle.
 * - `spawn` — spawns something (a ball, a projectile, a brick).
 * - `field` — changes the playfield for a while.
 * - `reset` — removes every effect.
 * - `none` — the `!None` sentinel.
 *
 * @typedef {'ball' | 'ship' | 'paddle' | 'spawn' | 'field' | 'reset' | 'none'} PowerUpKind
 */

/**
 * One power-up.
 */
export class PowerUp {
  /**
   * @param {ReflexiveObject} raw Parsed `.PowerUp` document.
   * @param {string} [key] Name of the file, without the extension.
   */
  constructor(raw, key = '') {
    /** Parsed document. */
    this.raw = raw;
    /** Name of the file, without the extension. */
    this.key = key;
  }

  /**
   * Reads a `.PowerUp` document.
   *
   * @param {unknown} raw Parsed document.
   * @param {string} [key] Name of the file, without the extension.
   * @returns {PowerUp} The power-up.
   */
  static from(raw, key = '') {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new PowerUp({}, key);
    }

    const candidate = /** @type {ReflexiveObject} */ (raw);
    const document =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    return new PowerUp(document, key);
  }

  /**
   * Name the level and the HUD use.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw.Name ?? this.raw['Display Name'] ?? this.key);
  }

  /**
   * Class the document declares, e.g. `CPowerUpAddPlugInToBall`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * Name shown instead of the generic one, when the ship has the power-up.
   *
   * @returns {string} The specialty name, or an empty string.
   */
  get specialtyName() {
    return String(this.raw['Specialty Name'] ?? '');
  }

  /**
   * Blurb shown in the HUD.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * Relative chance of being drawn.
   *
   * @returns {number} The weight, `0` when the round never drops it.
   */
  get weight() {
    return Number(this.raw['Occurrence Frequency Weighting'] ?? 0);
  }

  /**
   * Whether the power-up can break an obstacle brick.
   *
   * @returns {boolean} `true` when it is a level breaker.
   */
  get breaks() {
    return Number(this.raw['Is A Level Breaker'] ?? 0) !== 0;
  }

  /**
   * Points the player scores for picking it up.
   *
   * @returns {number} The score.
   */
  get score() {
    return Number(this.raw['Collection Score'] ?? 0);
  }

  /**
   * `Karma Type` (`Good Effect`, `Bad Effect`, `Neutral Effect`).
   *
   * @returns {string} The karma type.
   */
  get karma() {
    return String(this.raw['Karma Type'] ?? '');
  }

  /**
   * Tutorial page the power-up points at, or `!None`.
   *
   * @returns {string} The tutorial path.
   */
  get tutorial() {
    return String(this.raw.Tutorial ?? '');
  }

  /**
   * Cheat code that grants the power-up, when it has one.
   *
   * @returns {string} The cheat code.
   */
  get cheatCode() {
    return String(this.raw['Cheat Code'] ?? '');
  }

  /**
   * Speed at which the power-up falls, as stored in the document.
   *
   * @returns {number} The drop speed.
   */
  get dropSpeed() {
    return Number(this.raw['Drop Speed'] ?? 0);
  }

  /**
   * Speed multiplier of `CPowerUpFast` / `CPowerUpSlow`.
   *
   * @returns {number | undefined} The multiplier, when the document declares one.
   */
  get speed() {
    const value = Number(this.raw['New Speed']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Seconds a `CPowerUpFreeze` freezes the paddle.
   *
   * @returns {number | undefined} The duration in seconds.
   */
  get freezeSeconds() {
    const value = Number(this.raw['Seconds To Freeze']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Number of balls a `CPowerUpSplitBall` creates.
   *
   * @returns {number | undefined} The ball count.
   */
  get ballCount() {
    const value = Number(this.raw['New Ball Count']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Total angular spread of a split, in radians.
   *
   * @returns {number | undefined} The angle range.
   */
  get angleRange() {
    const value = Number(this.raw['New Angle Range']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Position spread of a split, in pixels.
   *
   * @returns {number | undefined} The position range.
   */
  get positionRange() {
    const value = Number(this.raw['New Position Range']);

    return Number.isFinite(value) ? value : undefined;
  }

  /**
   * Brick a helper or safety-bumper power-up spawns.
   *
   * @returns {string | undefined} The style sheet of the brick.
   */
  get brickToSpawn() {
    const value = this.raw['Brick to Spawn'];

    return typeof value === 'string' && value.length > 0 && value !== '!None' ? value : undefined;
  }

  /**
   * Sound played when the power-up is picked up.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get activationSound() {
    return String(this.raw['Activation Sound'] ?? '');
  }

  /**
   * Whether the HUD draws the power-up.
   *
   * @returns {boolean} `true` when the HUD calls it.
   */
  get showsInHud() {
    return Number(this.raw['Call a Power-up in HUD'] ?? 0) !== 0;
  }

  /**
   * How the power-up behaves.
   *
   * @returns {PowerUpKind} The category.
   */
  get kind() {
    if (this.plugin !== undefined) return 'ball';
    if (this.accessory !== undefined) return 'ship';

    if (this.type === 'CPowerUpBase') return 'none';
    if (this.type === 'CPowerUpNormalBall' || this.type === 'CPowerUpNormalShip') return 'reset';
    if (this.type.includes('Paddle')) return 'paddle';
    if (this.type === 'CPowerUpBallCatcher') return 'paddle';

    if (this.type === 'CPowerUpExtraBall' || this.type === 'CPowerUpSplitBall') return 'spawn';
    if (this.type === 'CPowerUpFast' || this.type === 'CPowerUpSlow') return 'field';
    if (this.type === 'CPowerUpFreeze') return 'field';
    if (this.type === 'CPowerUpSmallBall') return 'field';
    if (this.type === 'CPowerUpSaftyBumper') return 'field';

    return 'spawn';
  }

  /**
   * The `CBallPlugIn*` the power-up attaches to every ball.
   *
   * @returns {ReflexiveObject | undefined} The plug-in, when it has one.
   */
  get plugin() {
    for (const key of ['Plug-In to add to balls', 'Ball Plug-In', 'Ball Plug In']) {
      const node = this.raw[key];

      if (node !== null && typeof node === 'object' && !Array.isArray(node)) return node;
    }

    return undefined;
  }

  /**
   * The `CAccessory*` the power-up mounts on the ship.
   *
   * @returns {ReflexiveObject | undefined} The accessory, when it has one.
   */
  get accessory() {
    const node = this.raw['Ship Accessory'];

    return node !== null && typeof node === 'object' && !Array.isArray(node) ? node : undefined;
  }

  /**
   * The `CShot*` the mounted weapon fires.
   *
   * @returns {ReflexiveObject | undefined} The shot, when there is one.
   */
  get shot() {
    for (const candidate of [
      this.accessory?.['Shot Type'],
      this.plugin?.['Shot Type'],
      this.raw['Shot Type'],
    ]) {
      if (candidate !== null && typeof candidate === 'object' && !Array.isArray(candidate)) {
        return candidate;
      }
    }

    return undefined;
  }

  /**
   * The brick the power-up spawns, when it spawns one.
   *
   * @returns {ReflexiveObject | undefined} The brick, when it has one.
   */
  get spawns() {
    const node = this.raw['Brick to Spawn'];

    return node !== null && typeof node === 'object' && !Array.isArray(node) ? node : undefined;
  }

  /**
   * The image the HUD draws for it.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get sequence() {
    return String(this.raw['Primary Sequence'] ?? '');
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `PowerUp(${this.name}, ${this.kind})`;
  }
}

/**
 * Every power-up the dump holds.
 */
export class PowerUpCatalogue {
  /**
   * @param {Iterable<PowerUp>} [powerUps] Power-ups to start with.
   */
  constructor(powerUps = []) {
    /** Power-ups, keyed by the name the level uses. */
    this.byName = new Map();
    /** Power-ups, keyed by the file name without the extension. */
    this.byKey = new Map();

    for (const powerUp of powerUps) this.add(powerUp);
  }

  /**
   * Reads the catalogue out of a loaded dump.
   *
   * The dump is what `src/api` hands out: a map of file name to parsed
   * `.PowerUp` document.
   *
   * @param {Iterable<[string, unknown]> | Map<string, unknown>} entries Documents to read.
   * @returns {PowerUpCatalogue} The catalogue.
   */
  static from(entries) {
    const catalogue = new PowerUpCatalogue();
    const list = entries instanceof Map ? [...entries] : [...entries];

    for (const [key, raw] of list) {
      const name = key.replace(/\.PowerUp$/i, '');
      catalogue.add(PowerUp.from(raw, name));
    }

    return catalogue;
  }

  /**
   * Adds a power-up.
   *
   * @param {PowerUp} powerUp Power-up to add.
   * @returns {this} The catalogue, for chaining.
   */
  add(powerUp) {
    this.byName.set(powerUp.name, powerUp);
    if (powerUp.key.length > 0) this.byKey.set(powerUp.key, powerUp);

    return this;
  }

  /**
   * Looks a power-up up by display name or by file key.
   *
   * The ship style sheets still name their specialties by the pre-release file
   * key (`Bomb Ball`, `Shrink Paddle`), while the HUD and the tooltip show
   * the display name (`EMP Bomb`, `Shield Shrinker`).
   *
   * @param {string} name Name or key the level uses.
   * @returns {PowerUp | undefined} The power-up, when it exists.
   */
  get(name) {
    return this.byName.get(name) ?? this.byKey.get(name);
  }

  /**
   * How many power-ups the dump holds.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.byName.size;
  }

  /**
   * Every power-up, in the order the dump lists them.
   *
   * @returns {PowerUp[]} The power-ups.
   */
  get all() {
    return [...this.byName.values()];
  }

  /**
   * The power-ups a level may drop.
   *
   * The editor resolves a drop in three steps, and the order matters:
   *
   * 1. the round-wide `Disallowed Power-Ups` list wins;
   * 2. `Disallow All Level Breakers` removes everything that can break an
   *    obstacle brick;
   * 3. what is left is drawn with `Random.weighted`.
   *
   * @param {object} [options] Round-wide filters.
   * @param {Iterable<string>} [options.disallowed] Names the round forbids.
   * @param {boolean} [options.allowLevelBreakers] `false` when the round disables them.
   * @returns {PowerUp[]} The candidates, in catalogue order.
   */
  candidates(options = {}) {
    const disallowed = new Set(options.disallowed ?? []);
    const allowLevelBreakers = options.allowLevelBreakers ?? true;

    return this.all.filter((candidate) => {
      if (candidate.weight <= 0) return false;
      if (candidate.kind === 'none') return false;
      if (disallowed.has(candidate.name) || disallowed.has(candidate.key)) return false;
      if (!allowLevelBreakers && candidate.breaks) return false;

      return true;
    });
  }

  /**
   * Draws a power-up the way a destroyed brick does.
   *
   * @param {Random} random Generator to draw from.
   * @param {object} [options] Round-wide filters, forwarded to {@link candidates}.
   * @returns {PowerUp | undefined} The power-up, or `undefined` when the round
   *   forbids all of them.
   */
  draw(random, options = {}) {
    return random.weighted(this.candidates(options), (candidate) => candidate.weight);
  }
}
