import { Projectile } from '#data/Projectile.js';

/**
 * The player ship and the accessories it can carry.
 *
 * A `CPlayerShipStyleSheet` is small: the sprite sequence, whether the hull is
 * wider than the default, and the three "specialty" power-ups the ship can roll
 * instead of the generic pool.
 *
 * The weapons are **not** a table here: an accessory is the `Ship Accessory`
 * a `.PowerUp` document carries, so the dump decides which ones exist and what
 * they fire. {@link ShipAccessory} is the reader.
 *
 * @module game/Ship
 */

/**
 * A weapon the ship can mount.
 */
export class ShipAccessory {
  /**
   * @param {Record<string, any>} raw Parsed `CAccessory*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a `CAccessory*` node.
   *
   * @param {unknown} raw Parsed node.
   * @returns {ShipAccessory | undefined} The accessory, when `raw` is one.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

    return new ShipAccessory(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * Class the document declares, e.g. `CAccessoryGunLaser`.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * What the accessory fires.
   *
   * @returns {Projectile | undefined} The projectile, when the accessory fires one.
   */
  get shot() {
    return Projectile.from(this.raw['Shot Type']);
  }

  /**
   * Shortest time between two shots, in seconds.
   *
   * @returns {number} The delay, or `0` when the accessory does not fire.
   */
  get cooldown() {
    return Number(this.raw['Min Time Between Shots'] ?? 0);
  }

  /**
   * How many of them the ship can carry.
   *
   * @returns {number} The limit, or `0` when the document does not say.
   */
  get max() {
    return Number(this.raw['Maximum Number Of Guns'] ?? 0);
  }

  /**
   * Sound the accessory plays when it fires.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get sound() {
    return String(this.raw['Shot Sound'] ?? '');
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ShipAccessory(${this.type})`;
  }
}

/**
 * The player ship of a round.
 *
 * A round does not embed its ship: the player picks one, and the level only
 * decides which specialty power-ups may appear. The class models the sheet so a
 * level can be inspected without the game.
 */
export class Ship {
  /**
   * @param {Record<string, any>} [raw] Parsed `CPlayerShipStyleSheet` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
    /** Weapons currently mounted, outermost last.
     *
     * @type {ShipAccessory[]}
     */
    this.accessories = [];
  }

  /**
   * Reads a ship style sheet.
   *
   * @param {unknown} raw Parsed `CPlayerShipStyleSheet` node.
   * @returns {Ship} The ship.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Ship();

    return new Ship(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * Sprite sequence of the hull.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get sequence() {
    return String(this.raw['Ship Sequence'] ?? '');
  }

  /**
   * Whether the hull is drawn wider than the default one.
   *
   * @returns {boolean} `true` for the larger ships.
   */
  get hasLargerEngines() {
    return Number(this.raw['Ship Has Larger Engines'] ?? 0) !== 0;
  }

  /**
   * The specialty power-ups the ship may roll.
   *
   * A ship does not carry its specialties: it names them, and the power-up
   * catalogue says what they do. {@link Ship.specialtyPowerUps} is the join.
   *
   * @returns {string[]} Power-up names, in file order.
   */
  get specialties() {
    const list = this.raw['Ship Specialty Power-Ups']?.['Ship Specialty Power-Up'];
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map(String);
  }

  /**
   * The specialty power-ups, resolved against a catalogue.
   *
   * The retail data is stale here: the ships still name the power-ups by
   * their pre-release names (`Gun`, `Safty Bumper`, `Expand Paddle`) and the
   * power-ups were renamed before shipping (`Laser Blaster Gun`,
   * `Safety Bumper`, `Shield Expander`). The mismatch is in the game, so the
   * two lists are reported apart instead of being papered over.
   *
   * @param {{ get: (name: string) => any }} catalogue Catalogue to resolve against.
   * @returns {{ powerUps: any[]; missing: string[] }} What the catalogue knows,
   *   and the names it does not.
   */
  resolveSpecialties(catalogue) {
    const powerUps = [];
    const missing = [];

    for (const name of this.specialties) {
      const powerUp = catalogue.get(name);

      if (powerUp === undefined) missing.push(name);
      else powerUps.push(powerUp);
    }

    return { powerUps, missing };
  }

  /**
   * The specialty power-ups the catalogue knows.
   *
   * @param {{ get: (name: string) => any }} catalogue Catalogue to resolve against.
   * @returns {any[]} The power-ups, in file order.
   */
  specialtyPowerUps(catalogue) {
    return this.resolveSpecialties(catalogue).powerUps;
  }

  /**
   * Description shown when the player picks the ship.
   *
   * @returns {string} The blurb.
   */
  get description() {
    return String(this.raw['Ship Specialty Description'] ?? '');
  }

  /**
   * Mounts a weapon.
   *
   * @param {unknown} node `CAccessory*` node, or the power-up that grants it.
   * @returns {ShipAccessory | undefined} The accessory, when `node` is one.
   */
  mount(node) {
    const accessory = ShipAccessory.from(/** @type {any} */ (node)?.accessory ?? node);

    if (accessory === undefined) return undefined;

    this.accessories.push(accessory);

    return accessory;
  }

  /**
   * Drops the outermost weapon.
   *
   * @returns {ShipAccessory | undefined} The accessory that was dropped.
   */
  dismount() {
    return this.accessories.pop();
  }

  /**
   * The weapon the ship fires with, if any.
   *
   * @returns {ShipAccessory | undefined} The outermost accessory.
   */
  get weapon() {
    return this.accessories[this.accessories.length - 1];
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Ship(${this.sequence || 'default'}${this.weapon ? `, ${this.weapon.type}` : ''})`;
  }
}
