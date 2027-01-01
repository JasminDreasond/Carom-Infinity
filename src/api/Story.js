/**
 * How far the player is through the campaign.
 *
 * A planet is unlocked when the player has finished the ones the quest says
 * come first: `Unlock After Completing` is a count, not an index, so the
 * profile and the quest together decide what is open.
 *
 * ```js
 * const story = await game.story();
 *
 * story.planets[0].unlocked;  // true, the campaign always starts open
 * story.planets[9].unlocked;  // false, the profile has not got there
 * story.current;              // the first planet still open
 * ```
 *
 * @module api/Story
 */

/**
 * One planet, with the progress the profile has.
 *
 * @typedef {object} StoryPlanet
 * @property {import('#data/Quest.js').Planet} planet The planet itself.
 * @property {number} index Position in the campaign, from zero.
 * @property {boolean} unlocked Whether the player may play it.
 * @property {boolean} completed Whether the player finished it.
 * @property {number} rings Rings collected, when the pack has been played.
 * @property {number} totalRings Rings the pack has, `0` when it was not played.
 */

/**
 * The campaign, with progress.
 */
export class Story {
  /**
   * @param {import('#data/Quest.js').Quest} quest Campaign being read.
   * @param {StoryPlanet[]} planets One entry per planet.
   * @param {{ unlocked?: boolean; requires?: string }} [options] Campaign lock state.
   */
  constructor(quest, planets, options = {}) {
    /** Campaign being read. */
    this.quest = quest;
    /** One entry per planet, in play order. */
    this.planets = planets;
    /** Whether the campaign itself is unlocked. */
    this.unlocked = options.unlocked ?? true;
    /** Display name of the campaign that unlocks this one, when locked. */
    this.requires = options.requires;
  }

  /**
   * Reads the progress of a campaign.
   *
   * `Unlock After Completing` is how many planets the player has to have
   * finished, not the index of the one before: the retail campaign unlocks
   * two planets at once more than once, and the first one is always open so a
   * fresh save has somewhere to go.
   *
   * @param {import('#data/Quest.js').Quest} quest Campaign to read.
   * @param {(roundSet: string) => { completed: boolean; rings: number; totalRings: number }} progress
   *   What the profile knows about one level pack.
   * @param {{ unlocked?: boolean; requires?: string }} [options] Campaign lock state.
   * @returns {Story} The campaign, with progress.
   */
  static from(quest, progress, options = {}) {
    const planets = quest.planets.map((planet, index) => {
      const entry = progress(planet.roundSet);

      return {
        planet,
        index,
        unlocked: false,
        completed: entry.completed,
        rings: entry.rings,
        totalRings: entry.totalRings,
      };
    });

    const finished = planets.filter((entry) => entry.completed).length;

    for (const entry of planets) {
      entry.unlocked = finished >= entry.planet.unlockAfter;
    }

    return new Story(quest, planets, options);
  }

  /**
   * How many planets the campaign has.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.planets.length;
  }

  /**
   * The planets the player may play.
   *
   * @returns {StoryPlanet[]} The planets, in play order.
   */
  get available() {
    return this.planets.filter((entry) => entry.unlocked);
  }

  /**
   * The planets the player finished.
   *
   * @returns {StoryPlanet[]} The planets, in play order.
   */
  get completed() {
    return this.planets.filter((entry) => entry.completed);
  }

  /**
   * The planet the player should play next.
   *
   * The first open one that is not finished, so a player who replays an
   * earlier planet keeps their place.
   *
   * @returns {StoryPlanet | undefined} The planet, when there is one left.
   */
  get current() {
    return this.planets.find((entry) => entry.unlocked && !entry.completed);
  }

  /**
   * How much of the campaign the player finished, as a fraction.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get percent() {
    return this.planets.length === 0 ? 0 : this.completed.length / this.planets.length;
  }

  /**
   * Reads one planet.
   *
   * @param {string} name Name of the planet.
   * @returns {StoryPlanet | undefined} The planet, when the campaign has one.
   */
  get(name) {
    return this.planets.find((entry) => entry.planet.name === name);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Story(${this.quest.name}, ${this.completed.length}/${this.size})`;
  }
}
