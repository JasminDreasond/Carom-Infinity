/**
 * The lottery tables of a round.
 *
 * A lottery brick (`CBrickLottery`) does not drop a fixed power-up: it draws
 * from a named pool, and the pool is a property of the round, not of the
 * brick. The editor serialises it as `CLotteryLists`, which is what
 * {@link Lottery#fromLayout} reads.
 *
 * ```js
 * const lottery = Lottery.fromLayout(round);
 * const prize = lottery.draw('LotteryBlue', random);
 * ```
 *
 * A brick that names a group the round does not declare falls back to the
 * normal power-up table, which is what the game does: the group is a hint, not
 * a hard requirement.
 */
export class Lottery {
  /**
   * @param {Map<string, string[]>} [groups] Power-up names, keyed by group.
   * @param {import('#data/PowerUp.js').PowerUpCatalogue} [catalogue] Catalogue to
   *   fall back to when a group is empty.
   */
  constructor(groups = new Map(), catalogue) {
    /** Power-up names, keyed by the group the brick names. */
    this.groups = groups;
    /** Catalogue the fallback draws from. */
    this.catalogue = catalogue;
  }

  /**
   * Reads the tables a round declares.
   *
   * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to read.
   * @returns {Lottery} The tables, empty when the round declares none.
   */
  static fromLayout(layout) {
    // The round stores its dynamic blocks under `Dynamic Properties`, with a
    // space; `DynamicProperties` is accepted for the hand-written fixtures.
    const dynamic = /** @type {DynamicProperties | undefined} */ (
      layout.raw?.['Dynamic Properties'] ?? layout.raw?.DynamicProperties
    );
    const lists = dynamic?.['Lottery Lists']?.['Lottery Lists List']?.['Lottery Lists'];

    if (lists === undefined) return new Lottery();

    const entries = Array.isArray(lists) ? lists : [lists];
    const groups = new Map();

    for (const entry of entries) {
      const name = entry?.['Group Name'];
      if (typeof name !== 'string' || name.length === 0) continue;

      const pool = entry['Powerup Indexes List']?.Powerup;
      if (pool === undefined) continue;

      groups.set(name, (Array.isArray(pool) ? pool : [pool]).map(String));
    }

    return new Lottery(groups);
  }

  /**
   * Reports whether the round declares a group.
   *
   * @param {string} group Group to look for.
   * @returns {boolean} `true` when the group exists.
   */
  has(group) {
    return this.groups.has(group);
  }

  /**
   * The power-ups of a group.
   *
   * @param {string} group Group to read.
   * @returns {string[]} The power-ups, in file order.
   */
  pool(group) {
    return this.groups.get(group) ?? [];
  }

  /**
   * Looks a group up by its position in the file.
   *
   * `CBrickLottery` stores an index, not a name, so the runtime needs this
   * fallback when the brick did not name a group.
   *
   * @param {number} index Zero-based position.
   * @returns {string | undefined} The group name, when it exists.
   */
  groupAt(index) {
    return [...this.groups.keys()][index];
  }

  /**
   * Draws from a group.
   *
   * An empty pool falls back to the round-wide table, so a brick that names a
   * group the level forgot to fill in still drops something instead of
   * silently swallowing the prize.
   *
   * @param {string} group Group to draw from.
   * @param {import('#data/Random.js').Random} random Generator to draw from.
   * @param {{ disallowed?: Iterable<string>; allowLevelBreakers?: boolean }} [options]
   *   Round-wide filters.
   * @returns {string | undefined} The power-up, or `undefined` when there is
   *   nothing to drop.
   */
  draw(group, random, options = {}) {
    const disallowed = new Set(options.disallowed ?? []);
    const pool = this.pool(group).filter((name) => {
      if (disallowed.has(name)) return false;
      if (options.allowLevelBreakers === false && this.catalogue?.get(name)?.breaks === true) {
        return false;
      }

      return true;
    });

    if (pool.length > 0) return random.pick(pool);

    return this.catalogue?.draw(random, options)?.name;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Lottery(${[...this.groups.keys()].join(', ')})`;
  }
}
