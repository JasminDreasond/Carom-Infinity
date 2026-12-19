import { BallCatalogue } from '../data/Ball.js';
import { Ship } from '../data/Ship.js';

/**
 * What the player has, and what is still locked.
 *
 * A ship and a ball are the only things the player chooses, and neither has a
 * document that says so: the rank table is the only place that says "at 105
 * experience you unlock the Smiley ball". This is what turns the profile and
 * the rank table into the two lists the menus need.
 *
 * ```js
 * const ships = await game.ships_();
 *
 * ships.available;   // the ones the player can pick
 * ships.selected;    // the one the profile has
 * ships.select('BKR2 Ship');
 * ```
 *
 * @module api/Selectable
 */

/**
 * One thing the player can pick.
 *
 * @typedef {object} Option
 * @property {string} name Name the game shows.
 * @property {string} path Path the profile stores.
 * @property {boolean} unlocked Whether the player has it.
 * @property {number} experience Experience needed, `0` when it is a starter.
 * @property {boolean} [starter] `true` for the one the player begins with.
 */

/**
 * A list of things the player can pick, and which one is picked.
 */
export class Selectable {
  /**
   * @param {string} label What the list is, used by `toString`.
   * @param {Option[]} options Everything the dump defines.
   * @param {string} [selected] Path the profile has.
   */
  constructor(label, options, selected = '') {
    /** What the list is. */
    this.label = label;
    /** Everything the dump defines. */
    this.options = options;
    /** Path the profile has. */
    this.current = selected;
  }

  /**
   * Builds the list from the rank table.
   *
   * The first rank that unlocks a name wins: the retail table never unlocks
   * the same one twice, and a duplicate would be a bug in the data, not a
   * reason to show it twice.
   *
   * @param {string} label What the list is.
   * @param {Iterable<{ name: string; experience: number; ship?: string; ball?: string }>} ranks
   *   The rank table, lowest experience first.
   * @param {'ship' | 'ball'} kind Which of the two the rank unlocks.
   * @param {string} [selected] Path the profile has.
   * @returns {Selectable} The list.
   */
  static fromRanks(label, ranks, kind, selected = '') {
    /** @type {Option[]} */
    const options = [];
    const seen = new Set();

    for (const rank of ranks) {
      const path = kind === 'ship' ? rank.ship : rank.ball;
      if (path === undefined || path.length === 0 || seen.has(path)) continue;

      seen.add(path);
      options.push({
        name: path.split('/').pop() ?? path,
        path,
        unlocked: false,
        experience: rank.experience,
      });
    }

    // The one the player begins with is never in the table: there is no rank
    // to earn it at. It is still selectable, so it goes first.
    if (selected.length > 0 && !seen.has(selected)) {
      options.unshift({
        name: selected.split('/').pop() ?? selected,
        path: selected,
        unlocked: true,
        experience: 0,
        starter: true,
      });
    }

    return new Selectable(label, options, selected);
  }

  /**
   * Marks the options the player reached.
   *
   * @param {number} experience Experience the player has.
   * @returns {this} The list, for chaining.
   */
  unlockAt(experience) {
    for (const option of this.options) {
      option.unlocked = option.experience <= experience;
    }

    return this;
  }

  /**
   * How many options the list has.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.options.length;
  }

  /**
   * The options the player can pick.
   *
   * @returns {Option[]} The options, in rank order.
   */
  get available() {
    return this.options.filter((option) => option.unlocked);
  }

  /**
   * The options the player still has to earn.
   *
   * @returns {Option[]} The options, in rank order.
   */
  get locked() {
    return this.options.filter((option) => !option.unlocked);
  }

  /**
   * The option the profile has.
   *
   * @returns {Option | undefined} The option, when the profile names one.
   */
  get selected() {
    return this.options.find((option) => option.path === this.current);
  }

  /**
   * The option the player begins with.
   *
   * @returns {Option | undefined} The starter, when the table has one.
   */
  get starter() {
    return this.options.find((option) => option.starter === true);
  }

  /**
   * Picks an option.
   *
   * @param {string} name Name or path of the option.
   * @returns {Option | undefined} The option, or `undefined` when the player
   *   has not unlocked it.
   */
  select(name) {
    const option = this.options.find(
      (candidate) => candidate.name === name || candidate.path === name,
    );

    if (option === undefined || !option.unlocked) return undefined;

    this.current = option.path;

    return option;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Selectable(${this.label}, ${this.available.length}/${this.size})`;
  }
}

/**
 * Every ship and every ball, with what the profile unlocked.
 */
export class Selectables {
  /**
   * @param {Selectable} ships The ships.
   * @param {Selectable} balls The balls.
   * @param {Map<string, Ship>} [sheets] Ship style sheets, keyed by name.
   */
  constructor(ships, balls, sheets = new Map()) {
    /** The ships. */
    this.ships = ships;
    /** The balls. */
    this.balls = balls;
    /** Ship style sheets, keyed by the name the ship shows. */
    this.sheets = sheets;
  }

  /**
   * Builds both lists.
   *
   * @param {Iterable<{ name: string; experience: number; ship?: string; ball?: string }>} ranks
   *   The rank table.
   * @param {{ ship?: string; ball?: string }} [selected] Paths the profile has.
   * @param {Map<string, Ship>} [sheets] Ship style sheets, keyed by name.
   * @returns {Selectables} The lists.
   */
  static build(ranks, selected = {}, sheets = new Map()) {
    const list = [...ranks];

    return new Selectables(
      Selectable.fromRanks('ship', list, 'ship', selected.ship ?? ''),
      Selectable.fromRanks('ball', list, 'ball', selected.ball ?? ''),
      sheets,
    );
  }

  /**
   * Marks everything the player reached.
   *
   * @param {number} experience Experience the player has.
   * @returns {Selectables} The lists, for chaining.
   */
  unlockAt(experience) {
    this.ships.unlockAt(experience);
    this.balls.unlockAt(experience);

    return this;
  }

  /**
   * The ball catalogue, when the caller has one.
   *
   * @returns {BallCatalogue | undefined} The catalogue.
   */
  get catalogue() {
    return undefined;
  }
}
