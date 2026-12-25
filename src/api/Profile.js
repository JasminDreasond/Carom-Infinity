import { Achievement, AchievementHistory } from '#data/Achievement.js';
import { Difficulty } from '#data/Difficulty.js';
import { GameType, Progression, RoundStats, SuspendedGame } from '#data/Progression.js';
import { Hud } from '#data/Hud.js';
import { Mascot } from '#data/Mascot.js';
import { MusicPicker } from '#data/Music.js';
import { Ship } from '#data/Ship.js';

/**
 * Ship a brand new profile starts with.
 *
 * It is not in the rank table: there is no experience threshold to earn the
 * starter at, so the profile carries it explicitly.
 *
 * @type {string}
 */
export const DEFAULT_SHIP = 'Player Ship/Selectable Player Ships/Purple and Yellow Player Ship';

/**
 * Ball a brand new profile starts with.
 *
 * @type {string}
 */
export const DEFAULT_BALL = 'Ball/Selectable Player Balls/Ball';

/**
 * The player profile: `Stats.dat`.
 *
 * The profile is the only save file the game has, and the only document that
 * is *about* the player rather than about the game. It is also the one that
 * may be missing: an installation that was never played has none, and every
 * accessor here has to work on a blank one.
 *
 * ```js
 * const profile = await game.profile();
 *
 * profile.name;        // 'Player'
 * profile.experience;  // 535
 * profile.rank?.name;  // 'Olympic Contender'
 * profile.ships;       // every ship the player unlocked
 * ```
 *
 * @module api/Profile
 */

/**
 * The player profile.
 */
export class Profile {
  /**
   * @param {Record<string, any>} raw Parsed `CStats` node, or `{}` for a blank one.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads the profile the builder wrote.
   *
   * @param {unknown} raw Parsed `CStats` node.
   * @returns {Profile} The profile, blank when `raw` is not one.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Profile();

    return new Profile(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * Whether the dump shipped a profile at all.
   *
   * @returns {boolean} `true` when there is a player.
   */
  get exists() {
    return this.raw.Players?.Player !== undefined;
  }

  /**
   * The raw `CPlayerStats` node.
   *
   * @returns {Record<string, any>} The player.
   */
  get player() {
    const players = this.raw.Players?.Player;
    if (players === undefined) return {};

    return Array.isArray(players) ? (players[0] ?? {}) : players;
  }

  /**
   * The mutable `CPlayerStats` node, creating it when the save is blank.
   *
   * @returns {Record<string, any>} The player node.
   */
  #playerNode() {
    if (
      this.raw.Players === null ||
      typeof this.raw.Players !== 'object' ||
      Array.isArray(this.raw.Players)
    ) {
      this.raw.Players = { __class__: 'Array' };
    }

    const players = this.raw.Players;

    if (Array.isArray(players.Player)) {
      if (players.Player.length === 0) players.Player.push({ __class__: 'CPlayerStats' });

      return players.Player[0];
    }

    if (players.Player === null || typeof players.Player !== 'object') {
      players.Player = { __class__: 'CPlayerStats' };
    }

    return players.Player;
  }

  /**
   * Name the player goes by.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.player.Name ?? '');
  }

  /**
   * Renames the player.
   *
   * @param {string} value New name.
   */
  set name(value) {
    const name = String(value ?? '').trim();

    if (name.length === 0) {
      throw new Error('Profile.name: player name cannot be empty.');
    }

    this.#playerNode().Name = name;
  }

  /**
   * Experience the player has, across every campaign.
   *
   * @returns {number} The experience.
   */
  get experience() {
    return Number(this.player['Experience Points'] ?? 0);
  }

  /**
   * Sets the experience the player has.
   *
   * @param {number} value New experience.
   */
  set experience(value) {
    const experience = Number(value);

    if (!Number.isFinite(experience) || experience < 0) {
      throw new Error('Profile.experience: experience must be a non-negative number.');
    }

    this.#playerNode()['Experience Points'] = Math.floor(experience);
  }

  /**
   * The rank table and the progress through it.
   *
   * @param {unknown} [ranks] Parsed `Ranks.Object.txt`, when the caller has it.
   * @returns {Progression} The progression.
   */
  progression(ranks) {
    return Progression.from(
      { Players: { Player: this.player } },
      ranks === undefined ? { Ranks: { Rank: [] } } : ranks,
    );
  }

  /**
   * Ship the player last flew.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get ship() {
    return String(this.player['Ship Art'] ?? '');
  }

  /**
   * Picks the ship the profile flies.
   *
   * @param {string} value Path below `Resources/`.
   */
  set ship(value) {
    const path = String(value ?? '').trim();

    if (path.length === 0) {
      throw new Error('Profile.ship: ship path cannot be empty.');
    }

    this.#playerNode()['Ship Art'] = path;
  }

  /**
   * Ball the player last used.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get ball() {
    return String(this.player['Ball Art'] ?? '');
  }

  /**
   * Picks the ball the profile uses.
   *
   * @param {string} value Path below `Resources/`.
   */
  set ball(value) {
    const path = String(value ?? '').trim();

    if (path.length === 0) {
      throw new Error('Profile.ball: ball path cannot be empty.');
    }

    this.#playerNode()['Ball Art'] = path;
  }

  /**
   * Difficulty the player last picked.
   *
   * @returns {Difficulty} The difficulty.
   */
  get difficulty() {
    return Difficulty.from(this.player.Difficulty);
  }

  /**
   * How many levels in a row the player beat on a setting that counts.
   *
   * @returns {{ easy: number; insane: number }} The two streaks the game keeps.
   */
  get streaks() {
    const roundSets = [...this.roundSets.values()];

    /**
     * Reads the widest streak of the pack.
     *
     * @param {string} key Counter to read.
     * @returns {number} The streak.
     */
    const widest = (key) =>
      roundSets.reduce((best, entry) => Math.max(best, Number(entry?.[key] ?? 0)), 0);

    return {
      easy: widest('Consecutive Non Easy Levels Beat'),
      insane: widest('Consecutive Insane Levels Beat'),
    };
  }

  /**
   * Round the player left in the middle, when there is one.
   *
   * @returns {SuspendedGame} The suspended game.
   */
  get suspended() {
    return SuspendedGame.from(this.player['Suspended Game']);
  }

  /**
   * The game mode the player last played.
   *
   * @returns {GameType} The game type.
   */
  get gameType() {
    return GameType.from(this.player['Last Selected Game Type']);
  }

  /**
   * Every campaign the player has touched, keyed by round set.
   *
   * @returns {Map<string, Record<string, any>>} One entry per round set.
   */
  get roundSets() {
    const list = this.player['Stats For Round Sets']?.['Round Set'];
    const out = new Map();

    if (list === undefined) return out;

    for (const entry of Array.isArray(list) ? list : [list]) {
      const name = entry?.['Round Set Name'];
      if (typeof name === 'string') out.set(name, entry);
    }

    return out;
  }

  /**
   * Reads one level pack.
   *
   * The quest names a pack by its full path (`Rounds/Planets STANDARD
   * Pack/1 Main 1 Ricochet Station`); the profile keys it by the last segment
   * only, so the lookup goes through the basename.
   *
   * @param {string} name Round set, with or without the folder.
   * @returns {Record<string, any> | undefined} The entry, when the profile has it.
   */
  roundSet(name) {
    const direct = this.roundSets.get(name);
    if (direct !== undefined) return direct;

    const leaf = name.split('/').pop() ?? name;

    for (const [key, entry] of this.roundSets) {
      if (key === leaf || key.endsWith(`/${leaf}`)) return entry;
    }

    return undefined;
  }

  /**
   * The achievements the player earned.
   *
   * @param {Iterable<Achievement>} [catalogue] Achievements to read the names from.
   * @returns {AchievementHistory} The history.
   */
  achievements(catalogue) {
    const history = AchievementHistory.from(
      this.player['Dynamic Properties']?.['Achievement History'],
    );

    if (catalogue === undefined) return history;

    for (const achievement of catalogue) {
      if (achievement.isEarned(history.earned)) history.earned.add(achievement.name);
    }

    return history;
  }

  /**
   * The best run of a round, as the scoreboard keeps it.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @param {number} [index] Round to read; defaults to the first.
   * @returns {RoundStats} The counters.
   */
  statsFor(roundSet, index = 0) {
    const stats = new RoundStats();
    const entry = this.roundSets.get(roundSet);
    const win = entry?.['Best Game Stats'] ?? entry?.['Standard Quest Win Stats'];

    if (win === undefined) return stats;

    const best = Array.isArray(win) ? win[index] : win;
    if (best === undefined) return stats;

    stats.bricksDestroyed = Number(best.BricksDestroyed ?? 0);
    stats.ballsLost = Number(best.BallsLost ?? 0);
    stats.ballsRemaining = Number(best.BallsRemaining ?? 0);
    stats.ringsFound = Number(best.RingsFound ?? 0);
    stats.totalRings = Number(best.TotalRings ?? 0);
    stats.totalTimePlayed = Number(best.TotalTimePlayed ?? 0);
    stats.score = Number(best.TournamentScore ?? 0);

    return stats;
  }

  /**
   * The music the profile asks for, when the menu overrides the level.
   *
   * @returns {MusicPicker} The picker.
   */
  get music() {
    return MusicPicker.from(this.player['Music To Play']);
  }

  /**
   * The HUD layout the profile last used.
   *
   * @returns {Hud} The layout, empty when the profile does not carry one.
   */
  get hud() {
    return Hud.from(this.player['Hud Layout']);
  }

  /**
   * The mascot the profile last saw.
   *
   * @returns {Mascot} The mascot.
   */
  get mascot() {
    return Mascot.from(this.player['Mascot Animation']);
  }

  /**
   * The filter the level browser opens with.
   *
   * The catalog itself comes from the network, so the profile only carries the
   * filter the player left it on.
   *
   * @returns {Record<string, string>} The filter, empty when there is none.
   */
  get catalogFilter() {
    const raw = this.player.CatalogFilter;

    return raw !== null && typeof raw === 'object' ? { ...raw, __class__: undefined } : {};
  }

  /**
   * The ship the player is flying, as the game models it.
   *
   * @param {unknown} [sheet] Parsed `CPlayerShipStyleSheet`, when the caller has it.
   * @returns {Ship} The ship.
   */
  shipFor(sheet) {
    return Ship.from(sheet);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Profile(${this.name || 'blank'}, ${this.experience} xp)`;
  }
}
