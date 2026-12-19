/**
 * A party of players on one machine.
 *
 * `Mouse Party` is the mode where two or three people take turns with one
 * mouse, and the game keeps a score for each of them. The profile does not
 * store a party — a party is a session — so the class lives here and the
 * caller owns the lifetime.
 *
 * ```js
 * const party = new Party({ players: 3, gameType });
 *
 * party.add(1200);
 * party.current;   // 1, the next player
 * party.leader;    // the one in front
 * ```
 *
 * @module api/Party
 */

/**
 * A party of players.
 */
export class Party {
  /**
   * @param {object} [options] Party options.
   * @param {number} [options.players] How many are playing, `1` to `3`.
   * @param {import('../data/Progression.js').GameType} [options.gameType] Mode being played.
   * @param {number} [options.lives] Lives each player starts with.
   */
  constructor(options = {}) {
    /** Mode being played. */
    this.gameType = options.gameType;
    /** Lives each player starts with. */
    this.lives = options.lives ?? 3;
    /** Score per player, in turn order. */
    this.scores = Array.from({ length: Math.min(3, Math.max(1, options.players ?? 1)) }, () => 0);
    /** Index of the player whose turn it is. */
    this.turn = 0;
  }

  /**
   * How many players the party has.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.scores.length;
  }

  /**
   * Whether the party has more than one player.
   *
   * @returns {boolean} `true` when it is a party and not a solo run.
   */
  get isMultiplayer() {
    return this.scores.length > 1;
  }

  /**
   * The player whose turn it is.
   *
   * @returns {number} Zero-based index.
   */
  get current() {
    return this.turn;
  }

  /**
   * The score of every player, highest first.
   *
   * @returns {Array<{ player: number; score: number }>} The ranking.
   */
  get ranking() {
    return this.scores
      .map((score, player) => ({ player, score }))
      .sort((a, b) => b.score - a.score);
  }

  /**
   * The player in front, or `undefined` on a tie.
   *
   * @returns {number | undefined} Zero-based index.
   */
  get leader() {
    const [first, second] = this.ranking;

    if (first === undefined) return undefined;
    if (second !== undefined && second.score === first.score) return undefined;

    return first.player;
  }

  /**
   * Adds to the current player's score.
   *
   * @param {number} points Points to add.
   * @returns {number} The new score.
   */
  add(points) {
    this.scores[this.turn] = (this.scores[this.turn] ?? 0) + points;

    return this.scores[this.turn];
  }

  /**
   * Passes the mouse to the next player.
   *
   * @returns {number} The player whose turn it is now.
   */
  next() {
    this.turn = (this.turn + 1) % this.scores.length;

    return this.turn;
  }

  /**
   * Whether the party can be played.
   *
   * A mode with a `Maximum Players` of one is a solo mode, whatever the caller
   * asked for.
   *
   * @returns {boolean} `true` when more than one player can join.
   */
  get allowsParty() {
    return Number(this.gameType?.raw?.['Maximum Players'] ?? 1) > 1;
  }

  /**
   * The scores, as the scoreboard draws them.
   *
   * @returns {Array<{ player: number; score: number; leader: boolean }>} The scores.
   */
  toJSON() {
    const leader = this.leader;

    return this.scores.map((score, player) => ({
      player,
      score,
      leader: player === leader,
    }));
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Party(${this.size}p, turn ${this.turn}, ${this.scores.join('/')})`;
  }
}
