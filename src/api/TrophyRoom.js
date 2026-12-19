import { Achievement } from '../data/Achievement.js';

/**
 * The trophy room.
 *
 * The achievements the dump defines, the ones the profile earned, and the
 * difference between the two. The room is read-only: it reports, it does not
 * award.
 *
 * ```js
 * const room = await game.trophies();
 *
 * room.earned.length;   // 3
 * room.locked.length;   // 11
 * room.percent;         // 0.21
 * ```
 *
 * @module api/TrophyRoom
 */

/**
 * One trophy.
 *
 * @typedef {object} Trophy
 * @property {Achievement} achievement The achievement it shows.
 * @property {boolean} earned Whether the profile has it.
 * @property {boolean} [locked] Whether the difficulty in play blocks it.
 */

/**
 * The trophy room.
 */
export class TrophyRoom {
  /**
   * @param {Trophy[]} [trophies] Trophies to start with.
   */
  constructor(trophies = []) {
    /** Every trophy, in the order the dump lists them. */
    this.trophies = trophies;
  }

  /**
   * Builds the room from the catalogue and the profile.
   *
   * @param {Iterable<Achievement>} catalogue Achievements the dump defines.
   * @param {Iterable<string>} earned Names the profile earned.
   * @param {import('../data/Difficulty.js').Difficulty} [difficulty] Setting the
   *   player is on, when the caller wants the ones it locks reported.
   * @returns {TrophyRoom} The room.
   */
  static build(catalogue, earned, difficulty) {
    const names = new Set(earned);

    return new TrophyRoom(
      [...catalogue].map((achievement) => ({
        achievement,
        earned: names.has(achievement.name),
        locked: difficulty !== undefined && !achievement.allows(difficulty),
      })),
    );
  }

  /**
   * How many trophies exist.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.trophies.length;
  }

  /**
   * The trophies the profile earned.
   *
   * @returns {Achievement[]} The achievements.
   */
  get earned() {
    return this.trophies.filter((trophy) => trophy.earned).map((trophy) => trophy.achievement);
  }

  /**
   * The trophies the profile is missing.
   *
   * @returns {Achievement[]} The achievements.
   */
  get locked() {
    return this.trophies.filter((trophy) => !trophy.earned).map((trophy) => trophy.achievement);
  }

  /**
   * The trophies the difficulty in play makes unreachable.
   *
   * `Kids` and `Easy` stop the streak achievements from counting, so the
   * trophy room is the one place the player can see why.
   *
   * @returns {Achievement[]} The achievements.
   */
  get blocked() {
    return this.trophies.filter((trophy) => trophy.locked).map((trophy) => trophy.achievement);
  }

  /**
   * How much of the room is full, as a fraction.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get percent() {
    return this.trophies.length === 0 ? 0 : this.earned.length / this.trophies.length;
  }

  /**
   * Looks a trophy up.
   *
   * @param {string} name Achievement to look for.
   * @returns {Trophy | undefined} The trophy, when the dump defines it.
   */
  get(name) {
    return this.trophies.find((trophy) => trophy.achievement.name === name);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `TrophyRoom(${this.earned.length}/${this.size})`;
  }
}
