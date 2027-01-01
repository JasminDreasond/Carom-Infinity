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
   * @param {Stats} [raw] Parsed `CStats` node, or `{}` for a blank one.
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
    if (raw instanceof Profile) return raw;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Profile();

    return new Profile(/** @type {Stats} */ (raw));
  }

  /**
   * Whether the dump shipped a profile at all.
   *
   * @returns {boolean} `true` when there is a player.
   */
  get exists() {
    return this.#playerList().length > 0;
  }

  /**
   * Every player in the save, in file order.
   *
   * @returns {PlayerStats[]} The players.
   */
  get players() {
    return [...this.#playerList()];
  }

  /**
   * How many players the save has.
   *
   * @returns {number} The player count.
   */
  get playerCount() {
    return this.#playerList().length;
  }

  /**
   * The raw `CPlayerStats` node for the current player.
   *
   * @returns {PlayerStats} The player.
   */
  get player() {
    const players = this.#playerList();
    if (players.length === 0) return {};

    const index = Math.min(Math.max(0, this.currentPlayer), players.length - 1);

    return players[index] ?? {};
  }

  /**
   * The raw player list.
   *
   * @returns {PlayerStats[]} The live player nodes.
   */
  #playerList() {
    const players = this.raw.Players?.Player;
    if (players === undefined) return [];

    return Array.isArray(players) ? players : [players];
  }

  /**
   * Replaces the player list, keeping the save's array shape valid.
   *
   * @param {PlayerStats[]} players New player list.
   * @returns {void}
   */
  #setPlayerList(players) {
    if (
      this.raw.Players === null ||
      typeof this.raw.Players !== 'object' ||
      Array.isArray(this.raw.Players)
    ) {
      this.raw.Players = { __class__: 'Array' };
    }

    const container = this.raw.Players;

    if (players.length === 0) {
      container.Player = [];
    } else if (players.length === 1) {
      container.Player = players[0];
    } else {
      container.Player = players;
    }

    if (container['Item Count'] !== undefined) container['Item Count'] = players.length;
  }

  /**
   * The mutable `CPlayerStats` node, creating it when the save is blank.
   *
   * @returns {PlayerStats} The player node.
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

      const index = Math.min(Math.max(0, this.currentPlayer), players.Player.length - 1);

      return players.Player[index];
    }

    if (players.Player === null || typeof players.Player !== 'object') {
      players.Player = { __class__: 'CPlayerStats' };
    }

    return players.Player;
  }

  /**
   * Switches to another player in the save.
   *
   * @param {number} index Zero-based player index.
   * @returns {boolean} `true` when the player exists.
   */
  selectPlayer(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#playerList().length) return false;

    this.raw['Current Player'] = index;

    return true;
  }

  /**
   * Adds a player and makes it the current one.
   *
   * @param {string} name Player name.
   * @returns {PlayerStats} The new player.
   */
  createPlayer(name) {
    const value = String(name ?? '').trim();

    if (value.length === 0) {
      throw new Error('Profile.createPlayer: player name cannot be empty.');
    }

    const players = [...this.#playerList()];
    /** @type {PlayerStats} */
    const player = {
      __class__: 'CPlayerStats',
      Name: value,
      'Experience Points': 0,
      'Ship Art': DEFAULT_SHIP,
      'Ball Art': DEFAULT_BALL,
    };

    players.push(player);
    this.#setPlayerList(players);
    this.raw['Current Player'] = players.length - 1;

    return player;
  }

  /**
   * Resets one player to a brand-new save while keeping the profile name.
   *
   * @param {number} [index] Zero-based player index; defaults to the current one.
   * @returns {boolean} `true` when the player exists.
   */
  resetPlayer(index = this.currentPlayer) {
    const players = [...this.#playerList()];
    const current = players[index];

    if (current === undefined) return false;

    const name = String(current.Name ?? '').trim();

    players[index] = {
      __class__: 'CPlayerStats',
      ...(name.length > 0 ? { Name: name } : {}),
      'Experience Points': 0,
      'Ship Art': DEFAULT_SHIP,
      'Ball Art': DEFAULT_BALL,
    };
    this.#setPlayerList(players);

    return true;
  }

  /**
   * Renames one player.
   *
   * @param {number} index Zero-based player index.
   * @param {string} name New name.
   * @returns {boolean} `true` when the player exists.
   */
  renamePlayer(index, name) {
    const value = String(name ?? '').trim();
    const player = this.#playerList()[index];

    if (player === undefined) return false;
    if (value.length === 0) {
      throw new Error('Profile.renamePlayer: player name cannot be empty.');
    }

    player.Name = value;

    return true;
  }

  /**
   * Removes one player from the save.
   *
   * @param {number} index Zero-based player index.
   * @returns {boolean} `true` when the player was removed.
   */
  deletePlayer(index) {
    const players = [...this.#playerList()];
    if (!Number.isInteger(index) || index < 0 || index >= players.length) return false;

    const current = Math.min(Math.max(0, this.currentPlayer), Math.max(0, players.length - 1));

    players.splice(index, 1);
    this.#setPlayerList(players);

    if (players.length === 0) {
      this.raw['Current Player'] = 0;
    } else if (index < current) {
      this.raw['Current Player'] = current - 1;
    } else if (index === current) {
      this.raw['Current Player'] = Math.min(current, players.length - 1);
    } else {
      this.raw['Current Player'] = current;
    }

    return true;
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
   * `Suspended Game` lives inside each `CPlayerStatsForRoundSet` in the
   * original save, so the first non-empty one wins. A legacy save that stored
   * it directly on the player is still understood.
   *
   * @returns {SuspendedGame} The suspended game.
   */
  get suspended() {
    for (const entry of this.roundSets.values()) {
      const raw = entry?.['Suspended Game'];
      const name = entry?.['Round Set Name'];

      if (raw !== null && typeof raw === 'object') {
        const roundSet = raw['Round Set Name'] ?? name;

        return SuspendedGame.from(
          roundSet === undefined ? raw : { ...raw, 'Round Set Name': roundSet },
        );
      }

      if (typeof raw === 'string' && raw.trim().length > 0) {
        try {
          const parsed = JSON.parse(raw);

          if (parsed !== null && typeof parsed === 'object') {
            const roundSet = parsed['Round Set Name'] ?? name;

            return SuspendedGame.from(
              roundSet === undefined ? parsed : { ...parsed, 'Round Set Name': roundSet },
            );
          }
        } catch {
          // Not JSON: the original game stores a path/opaque string here.
        }

        return new SuspendedGame({
          'Round Set Name': name,
          'Starting Round Number': 0,
        });
      }
    }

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
   * @returns {Map<string, PlayerRoundSetStats>} One entry per round set.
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
   * @returns {PlayerRoundSetStats | undefined} The entry, when the profile has it.
   */
  roundSet(name) {
    if (typeof name !== 'string' || name.length === 0) return undefined;

    const direct = this.roundSets.get(name);
    if (direct !== undefined) return direct;

    const normalized = name.replace(/\\/g, '/');
    const leaf = normalized.split('/').pop() ?? normalized;
    const lower = leaf.toLowerCase();

    for (const [key, entry] of this.roundSets) {
      const candidate = key.replace(/\\/g, '/');
      const candidateLeaf = candidate.split('/').pop() ?? candidate;

      if (candidate === normalized || candidateLeaf === leaf) return entry;
      if (candidateLeaf.toLowerCase() === lower) return entry;
    }

    return undefined;
  }

  /**
   * Reads one of the three `CGameStats` blocks of a round set.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @param {'best' | 'totals' | 'last'} [block] Block to read.
   * @param {number} [index] Round to read when the block is an array.
   * @returns {ProfileGameStats | undefined} The raw block.
   */
  gameStatsFor(roundSet, block = 'best', index = 0) {
    const entry = this.roundSet(roundSet);
    if (entry === undefined) return undefined;

    const key = {
      best: 'Career Best',
      totals: 'Career Totals',
      last: 'Last Game Played',
    }[block];
    const value = entry[key] ?? (block === 'best' ? entry['Best Game Stats'] : undefined);
    const selected = Array.isArray(value) ? value[index] : value;

    return selected !== null && typeof selected === 'object' && !Array.isArray(selected)
      ? /** @type {ProfileGameStats} */ (selected)
      : undefined;
  }

  /**
   * The best run of a round set.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @returns {RoundStats} The counters.
   */
  careerBest(roundSet) {
    return this.#toRoundStats(this.gameStatsFor(roundSet, 'best'));
  }

  /**
   * The totals of a round set.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @returns {RoundStats} The counters.
   */
  careerTotals(roundSet) {
    return this.#toRoundStats(this.gameStatsFor(roundSet, 'totals'));
  }

  /**
   * The last run played of a round set.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @returns {RoundStats} The counters.
   */
  lastGamePlayed(roundSet) {
    return this.#toRoundStats(this.gameStatsFor(roundSet, 'last'));
  }

  /**
   * Converts one `CGameStats` block into {@link RoundStats}.
   *
   * @param {ProfileGameStats | undefined} raw Raw block.
   * @returns {RoundStats} The counters.
   */
  #toRoundStats(raw) {
    const stats = new RoundStats();
    if (raw === undefined) return stats;

    /**
     * Reads the first numeric field present.
     *
     * @param {...string} keys Keys to try, in order.
     * @returns {number} The value, or `0`.
     */
    const value = (...keys) => {
      for (const key of keys) {
        if (raw[key] !== undefined) return Number(raw[key]) || 0;
      }

      return 0;
    };

    stats.bricksDestroyed = value('Bricks Destroyed', 'BricksDestroyed');
    stats.ballsLost = value('Balls Lost', 'BallsLost');
    stats.ballsRemaining = value('Num Lives Left', 'BallsRemaining', 'Balls Remaining');
    stats.ringsFound = value('Rings Found', 'RingsFound');
    stats.totalRings = value('Total Rings', 'TotalRings');
    stats.totalTimePlayed = value('Seconds Played', 'Total Time Played', 'TotalTimePlayed');
    stats.score = value('Points Scored', 'Tournament Score', 'TournamentScore');

    return stats;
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
   * `Stats.dat` stores three `CGameStats` blocks per round set: the career
   * totals, the career best and the last game played. The scoreboard reads the
   * career best, falling back to the totals for an older save that never wrote
   * one.
   *
   * @param {string} roundSet Round set the round belongs to.
   * @param {number} [index] Round to read; defaults to the first.
   * @returns {RoundStats} The counters.
   */
  statsFor(roundSet, index = 0) {
    const entry = this.roundSet(roundSet);
    const win =
      entry?.['Career Best'] ??
      entry?.['Career Totals'] ??
      entry?.['Last Game Played'] ??
      entry?.['Best Game Stats'] ??
      this.player['Standard Quest Win Stats'];
    const best = Array.isArray(win) ? win[index] : win;

    return this.#toRoundStats(/** @type {ProfileGameStats | undefined} */ (best));
  }

  /**
   * The raw `CStats` tree.
   *
   * @returns {Stats} The parsed document.
   */
  toJSON() {
    return this.raw;
  }

  /**
   * The player's dynamic properties.
   *
   * @returns {ReflexiveObject} The `Dynamic Properties` node.
   */
  get dynamicProperties() {
    const raw = this.player['Dynamic Properties'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * The achievement work variables, as stored.
   *
   * @returns {ReflexiveObject} The `CAchievementWorkVariables` node.
   */
  get workVariables() {
    const raw = this.dynamicProperties['Achievement Work Variables'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * The tutorial pages the player has seen.
   *
   * @returns {unknown[]} The raw history list.
   */
  get tutorialHistory() {
    const history = /** @type {ReflexiveObject | undefined} */ (
      this.dynamicProperties['Tutorial History']
    );
    const displayed = /** @type {ReflexiveObject | undefined} */ (history?.['Have Been Displayed']);
    const raw = displayed?.['Has Been Displayed'];

    if (raw === undefined) return [];

    return Array.isArray(raw) ? raw : [raw];
  }

  /**
   * The achievement history, as stored.
   *
   * @returns {ReflexiveObject} The `CAchievementHistory` node.
   */
  get achievementHistory() {
    const raw = this.dynamicProperties['Achievement History'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * The per-quest lives, keyed by quest name.
   *
   * @returns {Map<string, PlayerQuestStats>} The quest stats.
   */
  get quests() {
    const list = this.player['Stats For Quests']?.Quest;
    const out = new Map();

    if (list === undefined) return out;

    for (const entry of Array.isArray(list) ? list : [list]) {
      const name = entry?.['Quest Name'];
      if (typeof name === 'string') out.set(name, entry);
    }

    return out;
  }

  /**
   * The campaign the player last selected.
   *
   * @returns {string} The quest path.
   */
  get selectedQuest() {
    return String(this.player['Quest Selected'] ?? '');
  }

  /**
   * The round set the player last selected.
   *
   * @returns {string} The round set path.
   */
  get selectedRoundSet() {
    return String(this.player['Selected Round Set'] ?? '');
  }

  /**
   * Whether the game has a round set selected.
   *
   * @returns {boolean} `true` when a round set is selected.
   */
  get hasSelectedRoundSet() {
    return Number(this.player['A RoundSet Has Been Selected'] ?? 0) !== 0;
  }

  /**
   * The win stats of a quest, as stored.
   *
   * @param {string} [name] Quest name; the standard quest when omitted.
   * @returns {ReflexiveObject} The `CWinStats` node.
   */
  winStats(name) {
    const key = name === undefined ? 'Standard Quest Win Stats' : `${name} Win Stats`;
    const raw = this.player[key];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * Whether the game already suggested the other modes.
   *
   * @returns {boolean} `true` when the suggestion was shown.
   */
  get hasSeenSuggestOtherModes() {
    return Number(this.player['Has Seen Suggest Other Modes'] ?? 0) !== 0;
  }

  /**
   * The game type the player last picked.
   *
   * @returns {string} The game type path.
   */
  get lastGameType() {
    return String(this.player['Last Selected Game Type'] ?? '');
  }

  /**
   * Index of the current player.
   *
   * @returns {number} The zero-based index.
   */
  get currentPlayer() {
    const value = Number(this.raw['Current Player'] ?? 0);

    return Number.isInteger(value) && value >= 0 ? value : 0;
  }

  /**
   * Extra demo time granted by the installation.
   *
   * @returns {number} The seconds.
   */
  get demoTimeExtensions() {
    return Number(this.raw['Demo Time Extensions'] ?? 0);
  }

  /**
   * Launches since the last version check.
   *
   * @returns {number} The count.
   */
  get programLaunchesSinceVersionCheck() {
    return Number(this.raw['Program Launches Since Version Check'] ?? 0);
  }

  /**
   * Totals across every player.
   *
   * @returns {ProfileGameStats} The `CGameStats` node.
   */
  get allPlayersTotals() {
    const raw = this.raw['All Players Totals'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * Best run across every player.
   *
   * @returns {ProfileGameStats} The `CGameStats` node.
   */
  get allPlayersBest() {
    const raw = this.raw['All Players Best'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * The game in progress.
   *
   * @returns {ProfileGameStats} The `CGameStats` node.
   */
  get currentGame() {
    const raw = this.raw['Current Game'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  /**
   * Session identifier the server assigned.
   *
   * @returns {number} The session id.
   */
  get sessionId() {
    return Number(this.raw.SessionID ?? 0);
  }

  /**
   * How many times the game was launched.
   *
   * @returns {number} The count.
   */
  get programLaunches() {
    return Number(this.raw['Program Launches'] ?? 0);
  }

  /**
   * Frames the game has drawn.
   *
   * @returns {number} The count.
   */
  get framesRunning() {
    return Number(this.raw['Frames Running'] ?? 0);
  }

  /**
   * Frames played in any mode.
   *
   * @returns {number} The count.
   */
  get framesPlayed() {
    return Number(this.raw['Frames Played'] ?? 0);
  }

  /**
   * Frames played in the old Mouse Party mode.
   *
   * The key keeps the original name from `Stats.dat`.
   *
   * @returns {number} The count.
   */
  get framesPlayedMouseParty() {
    return Number(this.raw['Frames Played Mouse Party'] ?? 0);
  }

  /**
   * Frames played in multiplayer.
   *
   * @returns {number} The count.
   */
  get framesPlayedMultiplayer() {
    return this.framesPlayedMouseParty;
  }

  /**
   * The catalog endpoints the game last talked to.
   *
   * @returns {ReflexiveObject} The `CCatalogWebResponse` node.
   */
  get urlDirectory() {
    const raw = this.raw['URL Directory'];

    return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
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
   * @returns {ReflexiveObject} The filter, empty when there is none.
   */
  get catalogFilter() {
    const raw = this.player.CatalogFilter;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {};

    const { __class__: _class, ...filter } = raw;

    return filter;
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
