/**
 * How hard the game is.
 *
 * The five settings are not in the dump: the game fixes them, and the only
 * trace they leave is the one the profile stores and the bonus the scoreboard
 * prints. The table lives here, with the strings the game prints.
 *
 * ```js
 * const difficulty = Difficulty.from(profile.difficulty);
 *
 * difficulty.name;    // 'Hard'
 * difficulty.bonus;   // 0.2
 * difficulty.breaksAchievements; // false
 * ```
 *
 * @module game/Difficulty
 */

/**
 * One setting.
 *
 * @typedef {object} DifficultyLevel
 * @property {number} id Value the profile stores.
 * @property {string} name Name the game prints.
 * @property {number} bonus Score multiplier, as a fraction.
 * @property {boolean} breaksStreak `true` for the settings that stop the
 *   "in a row" achievements from counting.
 */

/**
 * The five settings, easiest first.
 *
 * `Difficulty Bonus.ogg` plays when the round ends, and the game prints
 * `10% Medium Difficulty Bonus` and friends over the score, which is where the
 * three multipliers come from. Kids and Easy have none: the game does not
 * print "0% Easy Difficulty Bonus", it prints nothing.
 *
 * @type {readonly DifficultyLevel[]}
 */
export const LEVELS = Object.freeze([
  { id: 0, name: 'Kids', bonus: 0, breaksStreak: true },
  { id: 1, name: 'Easy', bonus: 0, breaksStreak: true },
  { id: 2, name: 'Medium', bonus: 0.1, breaksStreak: false },
  { id: 3, name: 'Hard', bonus: 0.2, breaksStreak: false },
  { id: 4, name: 'Insane', bonus: 0.3, breaksStreak: false },
]);

/**
 * The setting the game falls back to when the profile has none.
 *
 * `Medium` is what a fresh profile gets, and it is the first one that pays a
 * bonus.
 *
 * @type {DifficultyLevel}
 */
export const DEFAULT_LEVEL = LEVELS[2];

/**
 * One difficulty setting.
 */
export class Difficulty {
  /**
   * @param {DifficultyLevel} level The setting.
   */
  constructor(level) {
    /** The setting. */
    this.level = level;
  }

  /**
   * Reads a setting by the value the profile stores.
   *
   * A value the table does not know — a save from a newer build, or a corrupt
   * one — falls back to the default instead of throwing: a player who cannot
   * load their save has a worse problem than the wrong bonus.
   *
   * @param {unknown} id Value the profile stores.
   * @returns {Difficulty} The setting.
   */
  static from(id) {
    return new Difficulty(LEVELS.find((level) => level.id === Number(id)) ?? DEFAULT_LEVEL);
  }

  /**
   * Reads a setting by the name the game prints.
   *
   * @param {string} name Name to look for, case insensitive.
   * @returns {Difficulty} The setting.
   */
  static named(name) {
    const wanted = name.trim().toLowerCase();

    return new Difficulty(
      LEVELS.find((level) => level.name.toLowerCase() === wanted) ?? DEFAULT_LEVEL,
    );
  }

  /**
   * Every setting, easiest first.
   *
   * @returns {readonly DifficultyLevel[]} The settings.
   */
  static get all() {
    return LEVELS;
  }

  /**
   * Value the profile stores.
   *
   * @returns {number} The id.
   */
  get id() {
    return this.level.id;
  }

  /**
   * Name the game prints.
   *
   * @returns {string} The name.
   */
  get name() {
    return this.level.name;
  }

  /**
   * Score multiplier, as a fraction.
   *
   * @returns {number} `0` to `0.3`.
   */
  get bonus() {
    return this.level.bonus;
  }

  /**
   * Whether the "in a row" achievements count on this setting.
   *
   * The two of them that say so are `Longevity` and `Amazing Breath of Life`,
   * and the game says it in the description: *cannot be earned on Easy or Kids
   * difficulty settings*.
   *
   * @returns {boolean} `true` when the streaks are broken.
   */
  get breaksStreak() {
    return this.level.breaksStreak;
  }

  /**
   * Whether the setting is the hardest one.
   *
   * `Straight Jacket` asks for ten levels on `Insane`, so the check is not
   * "at least" anything: it is the top of the table.
   *
   * @returns {boolean} `true` for `Insane`.
   */
  get isInsane() {
    return this.level.id === LEVELS[LEVELS.length - 1].id;
  }

  /**
   * Applies the bonus to a score.
   *
   * @param {number} score Score before the bonus.
   * @returns {number} The score, rounded the way the scoreboard does.
   */
  apply(score) {
    return Math.round(score * (1 + this.bonus));
  }

  /**
   * @returns {string} The name.
   */
  toString() {
    return this.name;
  }
}
