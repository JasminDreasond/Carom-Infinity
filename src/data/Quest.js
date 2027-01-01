/**
 * The campaign: the planets the level browser shows.
 *
 * A `.Quest.txt` is the smallest document in the game and the one that ties
 * everything together: each planet names a `Round Set`, and that name is the
 * key the level manifest uses. Reading the two together is what turns a folder
 * full of level packs into a campaign.
 *
 * ```js
 * const quest = Quest.from(await dump.quest('Episode 2.Quest.txt'));
 *
 * for (const planet of quest.planets) {
 *   console.log(planet.name, '->', planet.roundSet);
 * }
 * ```
 *
 * @module game/Quest
 */

/**
 * One planet of a quest.
 */
export class Planet {
  /**
   * @param {QuestPlanet} [raw] Parsed `CPlanetInfo` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Name the level browser shows.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw['Display Name'] ?? '');
  }

  /**
   * Blurb shown under the name.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * Level pack the planet plays.
   *
   * This is the key the level manifest uses, so it is what
   * `Game.pack()` expects.
   *
   * @returns {string} The round set, without the extension.
   */
  get roundSet() {
    return String(this.raw['Round Set'] ?? '');
  }

  /**
   * How many planets must be completed before this one unlocks.
   *
   * @returns {number} The count.
   */
  get unlockAfter() {
    return Number(this.raw['Unlock After Completing'] ?? 0);
  }

  /**
   * Backgrounds the planet may pick from.
   *
   * @returns {string[]} Paths below `Resources/`, in file order.
   */
  get environments() {
    const list = this.raw.Environments?.Environment;
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map(String);
  }

  /**
   * Difficulty the level browser shows, from `1` to `5`.
   *
   * @returns {number} The difficulty.
   */
  get difficulty() {
    return Number(this.raw.Difficulty ?? 0);
  }

  /**
   * Icon the level browser draws for the planet.
   *
   * @param {'small' | 'medium' | 'large'} [size] Which of the three.
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  image(size = 'small') {
    const key = { small: 'Small', medium: 'Medium', large: 'Large' }[size] ?? 'Small';

    return String(/** @type {Record<string, unknown>} */ (this.raw)[`${key} Planet Image`] ?? '');
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Planet(${this.name} -> ${this.roundSet})`;
  }
}

/**
 * One campaign.
 */
export class Quest {
  /**
   * @param {ReflexiveObject} raw Parsed `CQuest` node.
   * @param {string} [key] Name of the file, without the extension.
   */
  constructor(raw = {}, key = '') {
    /** Parsed node. */
    this.raw = raw;
    /** Name of the file, without the extension. */
    this.key = key;
  }

  /**
   * Reads a `.Quest.txt`.
   *
   * @param {unknown} raw Parsed document.
   * @param {string} [key] Name of the file, without the extension.
   * @returns {Quest} The quest.
   */
  static from(raw, key = '') {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new Quest({}, key);
    }

    return new Quest(/** @type {ReflexiveObject} */ (raw), key);
  }

  /**
   * Name of the campaign.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw['Display Name'] ?? this.key);
  }

  /**
   * Blurb shown under the campaign name.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * Icon of the campaign in the selection screen.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get image() {
    return String(this.raw['Quest Image'] ?? '');
  }

  /**
   * Sort key the quest selection screen orders by.
   *
   * @returns {number} The sort rank; lower comes first.
   */
  get sortRank() {
    const value = Number(this.raw['Sort Rank'] ?? 0);

    return Number.isFinite(value) ? value : 0;
  }

  /**
   * Identifier the game stores for the campaign.
   *
   * @returns {number} The quest id, or `0` when the file does not set one.
   */
  get questId() {
    const value = Number(this.raw['Quest ID'] ?? 0);

    return Number.isFinite(value) ? value : 0;
  }

  /**
   * How many locked planets a specially marked game type may still enter.
   *
   * @returns {number} The number of locked planets, `0` when none are allowed.
   */
  get playableLockedPlanets() {
    const value = Number(this.raw['Number Of Playable Locked Planets'] ?? 0);

    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
  }

  /**
   * The planets, in the order the level browser shows them.
   *
   * @returns {Planet[]} The planets.
   */
  get planets() {
    const list = /** @type {{ Planet?: QuestPlanet | QuestPlanet[] } | undefined} */ (
      this.raw.Planets
    )?.Planet;
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map((planet) => new Planet(planet));
  }

  /**
   * How many planets the campaign has.
   *
   * @returns {number} The count.
   */
  get length() {
    return this.planets.length;
  }

  /**
   * The planet that plays a level pack.
   *
   * @param {string} roundSet Round set to look for.
   * @returns {Planet | undefined} The planet, when the campaign has one.
   */
  planetFor(roundSet) {
    return this.planets.find((planet) => planet.roundSet === roundSet);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Quest(${this.name}, ${this.planets.length} planet(s))`;
  }
}
