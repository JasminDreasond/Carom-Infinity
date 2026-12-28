/**
 * What the game counts while it is played.
 *
 * The profile keeps a flat block of counters in `Achievement Work Variables`,
 * and every one of them is a question the achievements ask: how many power-ups
 * the player caught, how many bricks they shot, how many level sets they beat.
 * Nothing on its own is interesting; together they are the player's statistics.
 *
 * ```js
 * const stats = await game.statistics();
 *
 * stats.get('Powerups Caught');   // 804
 * stats.byGroup('ball');          // the ball counters
 * stats.toJSON();                 // everything, for a screen
 * ```
 *
 * @module api/Statistics
 */

/**
 * The counters, grouped by what they are about.
 *
 * The profile stores one flat object; the game shows them under a handful of
 * headings, which is what this maps. A counter that is not listed here is
 * still read — it just falls under `misc`.
 *
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const GROUPS = Object.freeze({
  ball: ['Ball Speed Over 200 Duration', 'Ball Speed Over 200 Paddle Hits'],
  bricks: ['Bricks Shot With Laser Or Missile', 'Powerups Caught'],
  progress: [
    'Total Level Sets Beaten',
    'Levels Collected All Rings',
    'Has Collected All Rings This Round',
  ],
  streaks: [
    'Three Or More Balls Duration',
    'Consecutive Levels Without Power Ups',
    'Has Power Up Been Picked Up This Level',
    'Consecutive Non Easy Levels Beat Total',
    'Consecutive Mouse Party Levels Beat Total',
  ],
});

/**
 * What the game counts.
 */
export class Statistics {
  /**
   * @param {Record<string, number>} values Counter name to value.
   */
  constructor(values = {}) {
    /** Counter name to value. */
    this.values = values;
  }

  /**
   * Reads the counters out of a profile.
   *
   * @param {unknown} raw Parsed `CAchievementWorkVariables` node.
   * @returns {Statistics} The counters.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new Statistics();

    const node = /** @type {ReflexiveObject} */ (raw);

    /** @type {Record<string, number>} */
    const values = {};

    for (const [key, value] of Object.entries(node)) {
      if (key === '__class__' || typeof value !== 'number') continue;
      values[key] = value;
    }

    return new Statistics(values);
  }

  /**
   * Reads a counter.
   *
   * @param {string} name Counter to read.
   * @param {number} [fallback] Value used when the counter is missing.
   * @returns {number} The value.
   */
  get(name, fallback = 0) {
    return this.values[name] ?? fallback;
  }

  /**
   * How many counters the profile has.
   *
   * @returns {number} The count.
   */
  get size() {
    return Object.keys(this.values).length;
  }

  /**
   * The counters of one group.
   *
   * @param {keyof typeof GROUPS} group Group to read.
   * @returns {Record<string, number>} The counters, in group order.
   */
  byGroup(group) {
    /** @type {Record<string, number>} */
    const out = {};

    for (const name of GROUPS[group] ?? []) out[name] = this.get(name);

    return out;
  }

  /**
   * The counters the profile has that no group lists.
   *
   * @returns {string[]} The names, in profile order.
   */
  get ungrouped() {
    const grouped = new Set(Object.values(GROUPS).flat());

    return Object.keys(this.values).filter((name) => !grouped.has(name));
  }

  /**
   * The counters, highest first.
   *
   * @returns {Array<{ name: string; value: number }>} The counters.
   */
  get ranking() {
    return Object.entries(this.values)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }

  /**
   * The counters, as the profile stores them.
   *
   * @returns {Record<string, number>} The counters.
   */
  toJSON() {
    return { ...this.values };
  }
}
