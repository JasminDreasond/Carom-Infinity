/**
 * The ball.
 *
 * The ball is the one thing the player looks at for the whole game, and it is
 * the only selectable that has no document of its own: a ball is a `.Sequence`
 * under `Ball/Selectable Player Balls/`, so the sprite manifest is what says
 * which ones exist.
 *
 * ```js
 * const balls = await game.balls();
 *
 * balls.get('Smiley').sprite; // 'Ball/Selectable Player Balls/Smiley'
 * ```
 *
 * @module game/Ball
 */

/**
 * The prefix the sprite manifest puts in front of a ball.
 *
 * @type {string}
 */
export const BALL_PREFIX = 'Ball/Selectable Player Balls/';

/**
 * One ball.
 */
export class Ball {
  /**
   * @param {string} name Name the game shows.
   * @param {object} [options] Ball options.
   * @param {string} [options.sprite] Key of the sequence in the sprite manifest.
   */
  constructor(name, options = {}) {
    /** Name the game shows. */
    this.name = name;
    /** Key of the sequence in the sprite manifest. */
    this.sprite = options.sprite ?? `${BALL_PREFIX}${name}`;
  }

  /**
   * Reads a ball from the key of the sprite manifest.
   *
   * @param {string} key Key as it appears in the sprite manifest.
   * @returns {Ball | undefined} The ball, when the key is one.
   */
  static from(key) {
    if (typeof key !== 'string' || !key.startsWith(BALL_PREFIX)) return undefined;

    const name = key.slice(BALL_PREFIX.length).trim();

    return name.length === 0 ? undefined : new Ball(name, { sprite: key });
  }

  /**
   * The path the profile stores when the player picks it.
   *
   * @returns {string} Path below `Resources/`.
   */
  get path() {
    return `Ball/Selectable Player Balls/${this.name}`;
  }

  /**
   * @returns {string} The name.
   */
  toString() {
    return `Ball(${this.name})`;
  }
}

/**
 * Every ball the dump holds.
 */
export class BallCatalogue {
  /**
   * @param {Iterable<Ball>} [balls] Balls to start with.
   */
  constructor(balls = []) {
    /** Balls, keyed by name. */
    this.byName = new Map();

    for (const ball of balls) this.add(ball);
  }

  /**
   * Reads the catalogue out of the sprite manifest.
   *
   * @param {Iterable<string>} keys Keys of the sprite manifest.
   * @returns {BallCatalogue} The catalogue.
   */
  static from(keys) {
    const catalogue = new BallCatalogue();

    for (const key of keys) {
      const ball = Ball.from(key);
      if (ball !== undefined) catalogue.add(ball);
    }

    return catalogue;
  }

  /**
   * Adds a ball.
   *
   * @param {Ball} ball Ball to add.
   * @returns {this} The catalogue, for chaining.
   */
  add(ball) {
    this.byName.set(ball.name, ball);

    return this;
  }

  /**
   * Looks a ball up.
   *
   * @param {string} name Name the game shows.
   * @returns {Ball | undefined} The ball, when it exists.
   */
  get(name) {
    return this.byName.get(name);
  }

  /**
   * How many balls the dump holds.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.byName.size;
  }

  /**
   * Every ball, sorted by name.
   *
   * @returns {Ball[]} The balls.
   */
  get all() {
    return [...this.byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}
