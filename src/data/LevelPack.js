import { BrickLayout } from '#data/BrickLayout.js';

/**
 * A level pack — the editor's `CRoundSetUserMade`.
 *
 * A `.RicochetI` file is one of these, and so is the `Brick Layers` library
 * the game ships: the only difference is that nobody plays it.
 *
 * ```js
 * const pack = new LevelPack(ricochetToJson(buffer, 'Choices.RicochetI'));
 *
 * for (const round of pack.rounds) {
 *   console.log(round.name, round.bricks.length);
 * }
 * ```
 */
export class LevelPack {
  /**
   * @param {Record<string, any>} raw Parsed `CRoundSetUserMade` node.
   */
  constructor(raw) {
    /** Parsed node. Mutate it to change the pack. */
    this.raw = raw;
  }

  /**
   * Name the level browser shows.
   *
   * @returns {string} The pack name.
   */
  get name() {
    return String(this.raw['Display Name'] ?? '');
  }

  /**
   * Author of the pack.
   *
   * @returns {string} The author.
   */
  get author() {
    return String(this.raw.Author ?? '');
  }

  /**
   * Description of the pack.
   *
   * @returns {string} The description.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * The rounds, in play order.
   *
   * @returns {BrickLayout[]} The rounds.
   */
  get rounds() {
    const list = this.raw['Round List'];
    if (list === null || typeof list !== 'object') return [];

    const rounds = list.Round;
    if (rounds === undefined) return [];

    const items = Array.isArray(rounds) ? rounds : [rounds];

    return items
      .filter((round) => round !== null && typeof round === 'object')
      .map((round) => new BrickLayout(round));
  }

  /**
   * Number of rounds in the pack.
   *
   * @returns {number} The number of rounds.
   */
  get length() {
    return this.rounds.length;
  }

  /**
   * The round at a position.
   *
   * @param {number} index Zero-based position.
   * @returns {BrickLayout | undefined} The round, when it exists.
   */
  at(index) {
    return this.rounds[index];
  }

  /**
   * The round with a given display name.
   *
   * @param {string} name Name to look for.
   * @returns {BrickLayout | undefined} The round, when it exists.
   */
  round(name) {
    return this.rounds.find((candidate) => candidate.name === name);
  }

  /**
   * Every round and the bricks it contains, for the callers that only want to
   * walk the pack once.
   *
   * @returns {Generator<{ round: BrickLayout; index: number }>} The rounds.
   */
  *[Symbol.iterator]() {
    const rounds = this.rounds;

    for (const [index, round] of rounds.entries()) yield { round, index };
  }

  /**
   * The pack as it is written to disk.
   *
   * @returns {Record<string, any>} The parsed tree, live.
   */
  toJSON() {
    return this.raw;
  }
}
