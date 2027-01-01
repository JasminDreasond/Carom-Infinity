/**
 * The rings, and what they unlock.
 *
 * A ring is the game's currency, and the profile does not store a count: it
 * stores one **bitmask per round** in `Which Rings Found Each Round`, where
 * bit `n` is the ring the player picked up at position `n`. Everything else —
 * the count, the "all rings" bonus, the unlock — is derived from that.
 *
 * ```js
 * const rings = await game.rings();
 *
 * rings.total;                            // rings collected, everywhere
 * rings.forRoundSet('1 Main 1 Ricochet'); // rings in one pack
 * rings.percent;                          // 0..1, for the level browser
 * ```
 *
 * @module api/Rings
 */

/**
 * The rings of one round.
 *
 * @typedef {object} RoundRings
 * @property {string} roundSet Round set the round belongs to.
 * @property {number} index Zero-based position in the pack.
 * @property {number} mask Bit `n` is set when ring `n` was collected.
 */

/**
 * The widest a ring mask can be before it stops being a bitmask.
 *
 * The retail data uses values such as `62` (`0b111110`, five rings) and `38`
 * (`0b100110`, three of six), so the field is a mask and not a count.
 */
const MASK_BITS = 32;

/**
 * How many golden rings a round can hold.
 *
 * The masks are authoritative, but the profile only stores the bits that were
 * collected. Without this floor a save with 3/5 rings would make `incomplete`
 * and the percentage think the round only had 3 rings.
 */
export const RINGS_PER_ROUND = 5;

/**
 * Counts the bits of a ring mask.
 *
 * @param {number} mask Ring mask.
 * @returns {number} How many rings it holds.
 */
export function countRings(mask) {
  let value = Math.max(0, Math.trunc(mask));
  let count = 0;

  for (let bit = 0; bit < MASK_BITS; bit += 1) {
    if ((value & 1) === 1) count += 1;
    value >>>= 1;
  }

  return count;
}

/**
 * The ring collection.
 */
export class Rings {
  /**
   * @param {RoundRings[]} [rounds] Rings, one entry per round.
   */
  constructor(rounds = []) {
    /** One entry per round the player has seen. */
    this.rounds = rounds;
  }

  /**
   * Reads the rings out of a profile.
   *
   * The profile keeps one `CPlayerStatsForRoundSet` per pack, and inside it
   * one mask per round.
   *
   * @param {Map<string, PlayerRoundSetStats>} roundSets Profile entry per pack.
   * @returns {Rings} The collection.
   */
  static from(roundSets) {
    /** @type {RoundRings[]} */
    const rounds = [];

    for (const [roundSet, entry] of roundSets) {
      const list = entry?.['Which Rings Found Each Round']?.['Which Rings Found'];
      if (list === undefined) continue;

      for (const [index, mask] of (Array.isArray(list) ? list : [list]).entries()) {
        rounds.push({ roundSet, index, mask: Number(mask) || 0 });
      }
    }

    return new Rings(rounds);
  }

  /**
   * Rings collected, everywhere.
   *
   * @returns {number} The count.
   */
  get total() {
    return this.rounds.reduce((sum, round) => sum + countRings(round.mask), 0);
  }

  /**
   * The widest mask the player has, which is the number of rings a round has.
   *
   * Every round of the retail game has the same number of rings, so the widest
   * mask is the right denominator for the whole collection.
   *
   * @returns {number} The count.
   */
  get perRound() {
    if (this.rounds.length === 0) return 0;

    return this.rounds.reduce(
      (widest, round) => Math.max(widest, countRings(round.mask)),
      RINGS_PER_ROUND,
    );
  }

  /**
   * Rings that exist, everywhere.
   *
   * @returns {number} The count.
   */
  get available() {
    return this.rounds.length * this.perRound;
  }

  /**
   * How much of the game the player has cleared, as a fraction.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get percent() {
    const available = this.available;

    return available === 0 ? 0 : this.total / available;
  }

  /**
   * Rings collected in one pack.
   *
   * @param {string} roundSet Pack to read.
   * @returns {{ found: number; total: number }} The count.
   */
  forRoundSet(roundSet) {
    const mine = this.rounds.filter((round) => round.roundSet === roundSet);

    return {
      found: mine.reduce((sum, round) => sum + countRings(round.mask), 0),
      total: mine.length * this.perRound,
    };
  }

  /**
   * The rounds the player has not finished collecting.
   *
   * @returns {RoundRings[]} The rounds, in profile order.
   */
  get incomplete() {
    return this.rounds.filter((round) => countRings(round.mask) < this.perRound);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Rings(${this.total}/${this.available})`;
  }
}
