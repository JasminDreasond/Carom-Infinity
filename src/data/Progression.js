/**
 * What the player has done, and what it unlocked.
 *
 * `Stats.dat` is the only save file the game has: one `CPlayerStats` per
 * player, a `CPlayerStatsForQuest` per campaign and a
 * `CPlayerStatsForRoundSet` per level pack inside it. Ranks are a separate
 * table (`Resources/Ranks/Ranks.Object.txt`) that turns experience into a name
 * and, occasionally, into an unlock.
 *
 * ```js
 * const progress = Progression.from(statsJson, ranksJson);
 * progress.rankFor(535).name;        // 'Ace Pilot'
 * progress.unlocked(535).ships;      // every ship earned so far
 * ```
 *
 * @module game/Progression
 */

/**
 * One row of the rank table.
 *
 * @typedef {object} Rank
 * @property {string} name Display name, e.g. `Space Cadet`.
 * @property {number} experience Experience needed to reach it.
 * @property {string} [ship] `Ship Style Sheet To Unlock`, when it unlocks one.
 * @property {string} [ball] `Ball To Unlock`, when it unlocks one.
 */

/**
 * What one rank unlocks.
 *
 * @typedef {object} Unlocks
 * @property {string[]} ships Ship style sheets unlocked so far.
 * @property {string[]} balls Balls unlocked so far.
 */

/**
 * The rank table, and the experience the player has.
 */
export class Progression {
  /**
   * @param {Rank[]} [ranks] Rank table, lowest experience first.
   * @param {number} [experience] Experience the player has.
   */
  constructor(ranks = [], experience = 0) {
    /** Rank table, lowest experience first. */
    this.ranks = [...ranks].sort((a, b) => a.experience - b.experience);
    /** Experience the player has. */
    this.experience = experience;
  }

  /**
   * Reads the rank table and the player profile.
   *
   * @param {unknown} [stats] Parsed `Stats.dat`.
   * @param {unknown} [ranks] Parsed `Ranks.Object.txt`.
   * @returns {Progression} The progression.
   */
  static from(stats, ranks) {
    return new Progression(Progression.readRanks(ranks), Progression.readExperience(stats));
  }

  /**
   * Reads the rank table.
   *
   * @param {unknown} raw Parsed `CRanks` node.
   * @returns {Rank[]} The table, lowest experience first.
   */
  static readRanks(raw) {
    const node = /** @type {ReflexiveObject | undefined} */ (raw);
    const list = /** @type {ReflexiveObject | undefined} */ (node?.Ranks)?.Rank;
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map((rank) => {
      const entry = /** @type {ReflexiveObject} */ (rank);

      return {
        name: String(entry.Name ?? ''),
        experience: Number(entry['Experience Points'] ?? 0),
        ship: Progression.readUnlock(entry['Ship Style Sheet To Unlock']),
        ball: Progression.readUnlock(entry['Ball To Unlock']),
      };
    });
  }

  /**
   * Reads the experience of the first player in a profile.
   *
   * @param {unknown} raw Parsed `Stats.dat` node.
   * @returns {number} The experience, or `0` when the profile is empty.
   */
  static readExperience(raw) {
    const node = /** @type {ReflexiveObject | undefined} */ (raw);
    const players = /** @type {ReflexiveObject | undefined} */ (node?.Players)?.Player;
    if (players === undefined) return 0;

    const player = Array.isArray(players) ? players[0] : players;

    return Number(/** @type {ReflexiveObject | undefined} */ (player)?.['Experience Points'] ?? 0);
  }

  /**
   * Normalises an unlock field, which uses `!None` for "nothing".
   *
   * @param {unknown} value Value to read.
   * @returns {string | undefined} The unlock, when there is one.
   */
  static readUnlock(value) {
    if (typeof value !== 'string' || value.length === 0 || value === '!None') return undefined;

    return value;
  }

  /**
   * The rank the player has.
   *
   * @param {number} [experience] Experience to read; defaults to the profile.
   * @returns {Rank | undefined} The rank, or `undefined` when the table is empty.
   */
  rankFor(experience = this.experience) {
    let current;

    for (const rank of this.ranks) {
      if (rank.experience > experience) break;
      current = rank;
    }

    return current;
  }

  /**
   * The next rank, and how far away it is.
   *
   * @param {number} [experience] Experience to read; defaults to the profile.
   * @returns {{ rank: Rank; remaining: number } | undefined} The next rank,
   *   or `undefined` when the player has them all.
   */
  nextRank(experience = this.experience) {
    const next = this.ranks.find((rank) => rank.experience > experience);
    if (next === undefined) return undefined;

    return { rank: next, remaining: next.experience - experience };
  }

  /**
   * Everything the player has unlocked.
   *
   * @param {number} [experience] Experience to read; defaults to the profile.
   * @returns {Unlocks} The unlocks, in table order.
   */
  unlocked(experience = this.experience) {
    /** @type {Unlocks} */
    const unlocks = { ships: [], balls: [] };

    for (const rank of this.ranks) {
      if (rank.experience > experience) break;
      if (rank.ship !== undefined) unlocks.ships.push(rank.ship);
      if (rank.ball !== undefined) unlocks.balls.push(rank.ball);
    }

    return unlocks;
  }

  /**
   * The progress towards the next rank, as a fraction.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get progress() {
    const current = this.rankFor();
    const next = this.nextRank();

    if (current === undefined || next === undefined) return 1;

    const span = next.rank.experience - current.experience;
    if (span <= 0) return 1;

    return (this.experience - current.experience) / span;
  }
}

/**
 * The counters of one round, as the scoreboard shows them.
 *
 * The `CWinStats` block of `Stats.dat` keeps the best run of a round; the
 * class is what a game loop fills in as it plays.
 */
export class RoundStats {
  /** Bricks the player destroyed. */
  bricksDestroyed = 0;
  /** Balls the player lost. */
  ballsLost = 0;
  /** Balls left when the round was cleared. */
  ballsRemaining = 0;
  /** Rings the player collected. */
  ringsFound = 0;
  /** Rings the round has. */
  totalRings = 0;
  /** Seconds the round took. */
  totalTimePlayed = 0;
  /** Points scored. */
  score = 0;

  /**
   * Whether the round was cleared.
   *
   * @returns {boolean} `true` when every required brick is gone.
   */
  get isCleared() {
    return this.ballsRemaining > 0;
  }

  /**
   * The fraction of the rings the player found.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get ringPercent() {
    if (this.totalRings <= 0) return 0;

    return this.ringsFound / this.totalRings;
  }

  /**
   * Serialises the counters the way `CWinStats` stores them.
   *
   * @returns {Record<string, string>} The block, every value a string.
   */
  toJSON() {
    return {
      DateAwarded: new Date().toISOString().slice(0, 10),
      RingsFound: String(this.ringsFound),
      TotalRings: String(this.totalRings),
      RingPercent: String(Math.round(this.ringPercent * 100)),
      BricksDestroyed: String(this.bricksDestroyed),
      BallsLost: String(this.ballsLost),
      BallsRemaining: String(this.ballsRemaining),
      TotalTimePlayed: String(Math.round(this.totalTimePlayed)),
      TournamentScore: String(this.score),
    };
  }
}

/**
 * A game mode the player can pick.
 *
 * `CGameType` is what the main menu lists: a name, a description and the
 * options a level is played with. A level set can be played in more than one.
 */
export class GameType {
  /**
   * @param {ReflexiveObject} [raw] Parsed `CGameType` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a game type.
   *
   * @param {unknown} raw Parsed `CGameType` node.
   * @returns {GameType} The game type.
   */
  static from(raw) {
    if (typeof raw === 'string') {
      const name = raw.trim();

      return new GameType(name.length > 0 ? { Name: name } : {});
    }

    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new GameType();

    return new GameType(/** @type {ReflexiveObject} */ (raw));
  }

  /** @returns {string} Name shown in the menu. */
  get name() {
    return String(this.raw['Display Name'] ?? this.raw.Name ?? '');
  }

  /** @returns {string} Blurb shown under the name. */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /** @returns {boolean} `true` when the mode is a tutorial. */
  get isTutorial() {
    return Number(this.raw['Is Tutorial'] ?? 0) !== 0;
  }
}

/**
 * A round the player left in the middle.
 *
 * `CSuspendedGameStats` is what lets the player close the game on round 7 and
 * find it there when they come back.
 */
export class SuspendedGame {
  /**
   * @param {ReflexiveObject} [raw] Parsed `CSuspendedGameStats` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a suspended game.
   *
   * @param {unknown} raw Parsed `CSuspendedGameStats` node.
   * @returns {SuspendedGame} The suspended game.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new SuspendedGame();

    return new SuspendedGame(/** @type {ReflexiveObject} */ (raw));
  }

  /** @returns {string} Level set the round belongs to. */
  get roundSet() {
    return String(this.raw['Round Set Name'] ?? '');
  }

  /** @returns {number} Round the player stopped at, zero based. */
  get round() {
    return Number(this.raw['Starting Round Number'] ?? 0);
  }

  /**
   * @returns {boolean} `true` when there is a game to resume.
   */
  get exists() {
    return Object.keys(this.raw).length > 0;
  }
}
