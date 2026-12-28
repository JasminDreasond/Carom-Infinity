/**
 * The badges, and what unlocks them.
 *
 * An `.Achievement.txt` is pure data: a name, two descriptions, three images
 * and the id the platform knows it by. The game decides when one is earned; the
 * level only triggers it.
 *
 * ```js
 * const achievement = Achievement.from(raw, 'Amazing Breath of Life');
 * achievement.isEarned(history);
 * ```
 *
 * @module game/Achievement
 */

/**
 * One achievement.
 */
export class Achievement {
  /**
   * @param {ReflexiveObject} raw Parsed `CAchievement` node.
   * @param {string} [key] Name of the file, without the extension.
   */
  constructor(raw = {}, key = '') {
    /** Parsed node. */
    this.raw = raw;
    /** Name of the file, without the extension. */
    this.key = key;
  }

  /**
   * Reads an achievement.
   *
   * @param {unknown} raw Parsed `CAchievement` node.
   * @param {string} [key] Name of the file, without the extension.
   * @returns {Achievement} The achievement.
   */
  static from(raw, key = '') {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
      return new Achievement({}, key);

    return new Achievement(/** @type {ReflexiveObject} */ (raw), key);
  }

  /**
   * Name shown in the achievement list.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw['Display Name'] ?? this.key);
  }

  /**
   * What the player has to do.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * What the player sees when it pops.
   *
   * @returns {string} The message.
   */
  get earnedDescription() {
    return String(this.raw['Just Earned Description'] ?? '');
  }

  /**
   * Image drawn before the achievement is earned.
   *
   * @returns {string} Path below `Resources/`.
   */
  get lockedImage() {
    return String(this.raw['Un-Earned Image'] ?? '');
  }

  /**
   * Image drawn once the achievement is earned.
   *
   * @returns {string} Path below `Resources/`.
   */
  get earnedImage() {
    return String(this.raw['Earned Image'] ?? '');
  }

  /**
   * Whether the badge can be clicked in the list.
   *
   * @returns {boolean} `true` when it can.
   */
  get isClickable() {
    return Number(this.raw['Is Clickable When Earned'] ?? 0) !== 0;
  }

  /**
   * Identifier the platform knows the achievement by.
   *
   * @returns {number} The id, or `0` when the achievement is offline only.
   */
  get platformId() {
    return Number(this.raw['360 Achievement ID'] ?? 0);
  }

  /**
   * Whether the player earned it.
   *
   * @param {Iterable<string>} earned Names the profile has earned.
   * @returns {boolean} `true` when it is in the list.
   */
  isEarned(earned) {
    const key = this.name;

    for (const name of earned) {
      if (name === key || name === this.key) return true;
    }

    return false;
  }

  /**
   * Whether the achievement can be earned at a difficulty.
   *
   * The two that say so in their description — *cannot be earned on Easy or
   * Kids difficulty settings* — are the ones the streak counters back.
   *
   * @param {import('#data/Difficulty.js').Difficulty} difficulty Setting played at.
   * @returns {boolean} `true` when it can be earned.
   */
  allows(difficulty) {
    return !difficulty.breaksStreak;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Achievement(${this.name})`;
  }
}

/**
 * The achievements a profile has earned.
 */
export class AchievementHistory {
  /**
   * @param {Iterable<string>} [earned] Names already earned.
   */
  constructor(earned = []) {
    /** Names already earned. */
    this.earned = new Set(earned);
  }

  /**
   * Reads the history of a profile.
   *
   * The profile nests the list twice — `Have Been Earned` is the array,
   * `Has Been Earned` is the items — which is why the reader accepts both the
   * wrapped and the bare shape.
   *
   * @param {unknown} raw Parsed `CAchievementHistory` node.
   * @returns {AchievementHistory} The history.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new AchievementHistory();

    const node = /** @type {ReflexiveObject} */ (raw);
    const container = node['Have Been Earned'];
    let list;

    if (Array.isArray(container) || typeof container === 'string') {
      list = container;
    } else if (container !== null && typeof container === 'object') {
      list = /** @type {ReflexiveObject} */ (container)['Has Been Earned'];
    }

    if (list === undefined) list = node.Achievement;
    if (list === undefined) return new AchievementHistory();

    return new AchievementHistory(
      (Array.isArray(list) ? list : [list])
        .filter((name) => typeof name === 'string' && name.length > 0)
        .map((name) => String(name).split('/').pop() ?? '')
        .filter((name) => name.length > 0),
    );
  }

  /**
   * Records an achievement.
   *
   * @param {Achievement} achievement Achievement to record.
   * @returns {boolean} `true` when it is new.
   */
  earn(achievement) {
    if (this.earned.has(achievement.name)) return false;

    this.earned.add(achievement.name);

    return true;
  }

  /**
   * How many of a list the player earned.
   *
   * @param {Achievement[]} achievements Achievements to check.
   * @returns {number} The count.
   */
  count(achievements) {
    return achievements.filter((achievement) => achievement.isEarned(this.earned)).length;
  }
}
