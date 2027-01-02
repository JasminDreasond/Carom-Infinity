import { Brick, isBrick } from '#data/Brick.js';
import { BrickPlugIn } from '#data/BrickPlugIn.js';
import { Events } from '#data/Events.js';
import { evaluate, evaluateNumber } from '#data/Expression.js';
import { Lottery } from '#data/Lottery.js';
import { Random } from '#data/Random.js';
import { Scenery } from '#data/Scenery.js';
import { BOARD, Vector } from '#data/Vector.js';

/**
 * One playable round — the editor's `CBrickLayout`.
 *
 * The class is a **view** over the parsed tree, so editing the level is just
 * editing the object graph and {@link BrickLayout.toJSON} writes it back
 * unchanged:
 *
 * ```js
 * const layout = new BrickLayout(raw);
 *
 * for (const brick of layout.bricksNamed('Wall')) {
 *   brick.moveTo(brick.position.add(new Vector(0, 32)));
 * }
 *
 * layout.toJSON(); // same tree, moved
 * ```
 *
 * Mutating the level through the collection helpers
 * ({@link addBrick}, {@link removeBrick}) keeps `Item Count` in sync, which is
 * the one thing the file format will not forgive.
 */
export class BrickLayout {
  /**
   * @param {BrickLayoutDocument} raw Parsed `CBrickLayout` node.
   * @param {{ seed?: string | number }} [options] `seed` makes the round
   *   reproducible, which is what a test wants.
   */
  constructor(raw, options = {}) {
    /** Parsed node. Mutate it to change the round. */
    this.raw = raw;
    /** Name to brick, rebuilt lazily after a mutation. */
    this.index = /** @type {Map<string, Brick> | null} */ (null);
    /** Generator the round draws from. */
    this.random = new Random(options.seed ?? 'ricochet');
    /** Messages the bricks send each other. */
    this.events = new Events();
    /** Lottery tables the round declares. */
    this.lottery = Lottery.fromLayout(this);
    /** Bricks that were destroyed during the round. */
    this.destroyed = new Set();
    /** Bricks hidden by a script (`CBrickPlugInHide`). */
    this.hidden = new Set();
    /** Cached views, so variables and runtime state survive lookups. */
    this.brickCache = new Map();
  }

  /**
   * Hides or reveals a brick for the scripts that ask for it.
   *
   * @param {Brick} brick Brick to change.
   * @param {boolean} visible Whether the brick is visible.
   * @returns {void}
   */
  setVisible(brick, visible) {
    if (visible) this.hidden.delete(brick.raw);
    else this.hidden.add(brick.raw);
    brick.visible = visible;
  }

  /**
   * Whether a brick is currently hidden by a script.
   *
   * @param {Brick} brick Brick to test.
   * @returns {boolean} `true` when the brick is hidden.
   */
  isHidden(brick) {
    return this.hidden.has(brick.raw) || brick.visible === false;
  }

  /**
   * Whether a brick is completely outside the 800x600 board.
   *
   * @param {Brick} brick Brick to test.
   * @returns {boolean} `true` when the brick cannot be hit.
   */
  isOffScreen(brick) {
    const { x, y } = brick.position;

    return x < 0 || y < 0 || x >= BOARD.width || y >= BOARD.height;
  }

  /**
   * Returns the stable {@link Brick} view for a raw node.
   *
   * @param {LevelBrick} raw Parsed node.
   * @returns {Brick} The cached brick.
   */
  brickFor(raw) {
    let brick = this.brickCache.get(raw);

    if (brick === undefined) {
      brick = new Brick(raw, this);
      this.brickCache.set(raw, brick);
    }

    return brick;
  }

  /**
   * Marks a brick as destroyed, hiding it from the goal and expressions.
   *
   * @param {Brick} brick Brick that was destroyed.
   * @returns {void}
   */
  markDestroyed(brick) {
    this.destroyed.add(brick.raw);
  }

  /**
   * @param {Brick} brick Brick to test.
   * @returns {boolean} `true` when the brick was destroyed.
   */
  isDestroyed(brick) {
    return this.destroyed.has(brick.raw);
  }

  /**
   * Every brick that is still standing, in file order.
   *
   * @returns {Brick[]} The live bricks.
   */
  get liveBricks() {
    return this.bricks.filter((brick) => !this.isDestroyed(brick));
  }

  /**
   * Name the level browser shows.
   *
   * @returns {string} The display name.
   */
  get name() {
    return String(this.raw['Display Name'] ?? '');
  }

  /**
   * Author the level browser shows.
   *
   * @returns {string} The author.
   */
  get author() {
    return String(this.raw.Author ?? '');
  }

  /**
   * Every brick of the round, in file order.
   *
   * The array is a fresh one, so it is safe to filter or sort; the bricks
   * themselves are live.
   *
   * @returns {Brick[]} The bricks.
   */
  get bricks() {
    return this.list().map((raw) => this.brickFor(raw));
  }

  /**
   * Background the round is drawn on.
   *
   * @returns {string} Path below `Resources/`, e.g. `Environments/Space/Space`.
   */
  get background() {
    return String(this.raw['Background Type'] ?? '');
  }

  /**
   * What is drawn behind the bricks.
   *
   * @returns {Scenery} The decoration set.
   */
  get scenery() {
    return Scenery.from(this.raw.DecorationSet);
  }

  /**
   * Every power-up the round forbids, in file order.
   *
   * @returns {string[]} The names.
   */
  get disallowedPowerUps() {
    const value = this.raw['Disallowed Power-Ups'];
    const list =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value.Disallowed
        : value;

    if (list === undefined || list === null) return [];

    return (Array.isArray(list) ? list : [list]).map(String).filter((name) => name.length > 0);
  }

  /**
   * Every power-up the player starts the round with.
   *
   * @returns {string[]} The names.
   */
  get automaticPowerUps() {
    const value = this.raw['Automatic Power Ups'];
    const list =
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value.Automatic
        : value;

    if (list === undefined || list === null) return [];

    return (Array.isArray(list) ? list : [list]).map(String).filter((name) => name.length > 0);
  }

  /**
   * Whether the round lets a power-up break an obstacle brick.
   *
   * @returns {boolean} `true` unless the round disables them.
   */
  get allowsLevelBreakers() {
    return Number(this.raw['Disallow All Level Breakers'] ?? 0) === 0;
  }

  /**
   * Whether the round forbids its automatic power-ups from being dropped.
   *
   * @returns {boolean} `true` when automatic power-ups are disabled.
   */
  get disallowsAutomaticPowerUps() {
    return Number(this.raw['Disallow Automatic Power-Ups'] ?? 0) !== 0;
  }

  /**
   * Alias for {@link BrickLayout#disallowsAutomaticPowerUps}.
   *
   * @returns {boolean} `true` when automatic power-ups are disabled.
   */
  get disallowAutomaticPowerUps() {
    return this.disallowsAutomaticPowerUps;
  }

  /**
   * Whether the poisonous spaceship may spawn in this round.
   *
   * @returns {boolean} `true` unless the round disables it.
   */
  get allowsPoisonousSpaceship() {
    return Number(this.raw['Allow Poisonous Spaceship'] ?? 1) !== 0;
  }

  /**
   * Whether the bombing spaceship may spawn in this round.
   *
   * @returns {boolean} `true` unless the round disables it.
   */
  get allowsBombingSpaceship() {
    return Number(this.raw['Allow Bombing Spaceship'] ?? 1) !== 0;
  }

  /**
   * Extra chance of a conditional extra life.
   *
   * @returns {number} The probability stored by the editor.
   */
  get conditionalExtraLifeChance() {
    return Number(this.raw['Additional Chance Of Getting Conditional Extra Life'] ?? 0);
  }

  /**
   * Size of the board the round was authored on.
   *
   * It is 800x600 for every round the editor ships, but the decoration set can
   * be larger, which is how a level draws outside the playfield.
   *
   * @returns {Vector} The board size.
   */
  get size() {
    return new Vector(BOARD.width, BOARD.height);
  }

  // -- Play state ----------------------------------------------------------
  //
  // The values below are what an expression reads. They live on the round so a
  // level can be evaluated head-lessly, before the game runs.

  /** Points scored so far. */
  score = 0;

  /** Lives left. */
  lives = 3;

  /** Rings collected in this round. */
  rings = 0;

  /** Seconds since the round started. */
  elapsed = 0;

  /** Bricks the brick layer created at runtime. */
  bricksCreated = 0;

  /** Name the player is using. */
  playerName = '';

  /** Ships left, including the one in play. */
  ships = 1;

  /** Balls in play. */
  balls = 0;

  /** Balls that are moving. */
  movingBalls = 0;

  /** Times the ball bounced off the ship. */
  shipBounces = 0;

  /** Position and speed of the ball, for the expressions that read them. */
  ball = { angle: 0, speed: 0 };

  /** Position of the ball, read by `CScriptPositionBall`. */
  ballPosition = new Vector();

  /** Position of the player ship, read by `CScriptPositionPlayerShip`. */
  shipPosition = new Vector();

  /** Current width of the paddle. */
  paddleWidth = 80;

  /** Current height of the paddle. */
  paddleHeight = 14;

  /** Current ball radius. */
  ballRadius = 6;

  /** Whether the paddle catches the ball. */
  ballCatcher = false;

  /** Seconds the ship remains frozen. */
  freeze = 0;

  /** Active power-ups, keyed by name. */
  activePowerUps = new Map();

  // -- Lookup --------------------------------------------------------------

  /**
   * Finds a brick by the name a script would use.
   *
   * The index is built on first use and dropped by every mutation, so a script
   * that renames a brick keeps working.
   *
   * @param {string} name Name to look for.
   * @returns {Brick | undefined} The brick, when it exists.
   */
  find(name) {
    if (this.index === null) {
      this.index = new Map();

      for (const brick of this.bricks) {
        if (brick.name.length > 0 && !this.index.has(brick.name)) {
          this.index.set(brick.name, brick);
        }
      }
    }

    return this.index.get(name);
  }

  /**
   * Every brick with a name.
   *
   * @param {string} name Name to look for.
   * @returns {Brick[]} The bricks, in file order.
   */
  bricksNamed(name) {
    return this.bricks.filter((brick) => brick.name === name);
  }

  /**
   * Every brick that uses a style sheet.
   *
   * @param {string} style Style sheet to match.
   * @returns {Brick[]} The bricks, in file order.
   */
  bricksWithStyle(style) {
    return this.bricks.filter((brick) => brick.style === style);
  }

  /**
   * Every brick of a class.
   *
   * @param {string} type Class to match, e.g. `CBrickCoin`.
   * @returns {Brick[]} The bricks, in file order.
   */
  bricksOfType(type) {
    return this.bricks.filter((brick) => brick.type === type);
  }

  /**
   * Every brick inside a box, the way `Bricks Near Position` counts them.
   *
   * @param {Vector} centre Centre of the box.
   * @param {Vector} size Half-extent of the box, in pixels.
   * @returns {Brick[]} The bricks, in file order.
   */
  bricksInBox(centre, size) {
    return this.bricks.filter((brick) => {
      const position = brick.position;

      return Math.abs(position.x - centre.x) <= size.x && Math.abs(position.y - centre.y) <= size.y;
    });
  }

  /**
   * Number of bricks that still have to be destroyed to clear the round.
   *
   * A brick the player has to break is the one the brick layer places and the
   * ship can break; a decoration or a position marker never counts.
   *
   * @returns {number} The number of required bricks.
   */
  get requiredBricks() {
    return this.bricks.filter((brick) => brick.isRequired && !this.isDestroyed(brick)).length;
  }

  // -- Mutation -----------------------------------------------------------

  /**
   * Adds a brick to the round.
   *
   * @param {LevelBrick | Brick} brick Brick to add.
   * @returns {Brick} The brick that was added.
   * @throws {TypeError} When `brick` is not a brick.
   */
  addBrick(brick) {
    const raw = brick instanceof Brick ? brick.raw : brick;

    if (!isBrick(raw)) {
      throw new TypeError('addBrick: "brick" must be a brick node with a __class__.');
    }

    const list = this.list();
    list.push(raw);
    this.write(list);
    this.index = null;
    this.destroyed.delete(raw);

    return this.brickFor(raw);
  }

  /**
   * Removes a brick from the round.
   *
   * @param {Brick} brick Brick to remove.
   * @returns {boolean} `true` when the brick was part of the round.
   */
  removeBrick(brick) {
    const list = this.list();
    const next = list.filter((raw) => raw !== brick.raw);

    if (next.length === list.length) return false;

    this.write(next);
    this.index = null;
    this.brickCache.delete(brick.raw);
    this.destroyed.delete(brick.raw);

    return true;
  }

  /**
   * Evaluates an expression against the round.
   *
   * @param {unknown} node Expression to evaluate.
   * @param {import('#data/Brick.js').Brick} [brick] Brick that owns the expression.
   * @returns {import('#data/Expression.js').ExpressionValue} The value.
   */
  evaluate(node, brick) {
    return evaluate(node, {
      level: this,
      brick,
      variables: brick?.variables,
      resolve: (name) => this.find(name),
    });
  }

  /**
   * Evaluates an expression and coerces it to a number.
   *
   * @param {unknown} node Expression to evaluate.
   * @param {import('#data/Brick.js').Brick} [brick] Brick that owns the expression.
   * @returns {number} The value.
   */
  evaluateNumber(node, brick) {
    return evaluateNumber(node, {
      level: this,
      brick,
      variables: brick?.variables,
      resolve: (name) => this.find(name),
    });
  }

  /**
   * Resolves a `CScriptPosition*` node to a point.
   *
   * @param {unknown} node Position node.
   * @param {import('#data/Expression.js').ExpressionContext} [context] World the
   *   node is read from; defaults to the round itself.
   * @returns {Vector} The point, or the origin when the node is unknown.
   */
  positionOf(node, context = { level: this }) {
    if (node === null || typeof node !== 'object') return new Vector();

    const value = /** @type {ReflexiveObject} */ (node);
    const kind = String(value.__class__ ?? '');

    switch (kind) {
      case 'CScriptPositionAbsolutePoint':
        return Vector.from(value.Position);

      case 'CScriptPositionPointRelativeToBrickStartingPosition': {
        const start = context.brick?.startPosition ?? new Vector();

        return start.add(Vector.from(value.Position));
      }

      case 'CScriptPositionNamedObject':
      case 'CScriptPositionNammedObject': {
        const reference = value.Position ?? value;
        const name = String(
          reference !== null && typeof reference === 'object' && 'Name' in reference
            ? /** @type {ReflexiveObject} */ (/** @type {unknown} */ (reference)).Name
            : '',
        );
        const normalized = name.trim().toLowerCase();

        if (normalized === 'this' || normalized === 'thisbrick') {
          return context.brick?.position.clone() ?? new Vector();
        }

        return this.find(name)?.position ?? new Vector();
      }

      case 'CScriptPositionThisBrick':
        return context.brick?.position ?? new Vector();

      case 'CScriptPositionBall':
        return this.ballPosition.clone();

      case 'CScriptPositionPlayerShip':
        return this.shipPosition.clone();

      case 'CScriptPositionCalculatedPoint': {
        const world = {
          ...context,
          level: context.level ?? this,
          resolve: context.resolve ?? ((name) => this.find(name)),
        };
        const point = new Vector(evaluateNumber(value.X, world), evaluateNumber(value.Y, world));

        if (Number(value['Relative To Starting Point'] ?? 0) !== 0) {
          const start = context.brick?.startPosition;

          if (start !== undefined) return start.add(point);
        }

        return point;
      }

      default:
        return new Vector();
    }
  }

  /**
   * The behaviour tree of a brick.
   *
   * @param {Brick} brick Brick to read.
   * @returns {BrickPlugIn | undefined} The tree, when the brick has one.
   */
  pluginsFor(brick) {
    const raw = brick.raw.PlugIns;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

    return new BrickPlugIn(/** @type {ReflexiveObject} */ (raw), brick);
  }

  /**
   * The round as it is written to disk.
   *
   * @returns {BrickLayoutDocument} The parsed tree, live.
   */
  toJSON() {
    return this.raw;
  }

  /**
   * The bricks array of the parsed tree.
   *
   * @returns {LevelBrick[]} The live array.
   */
  list() {
    const bricks = this.raw.Bricks;
    if (bricks === null || typeof bricks !== 'object') return [];

    const value = bricks.Brick;
    if (value === undefined) return [];

    return Array.isArray(value) ? value : [value];
  }

  /**
   * Replaces every brick, preserving the cached views of nodes that remain.
   *
   * The editor uses this to undo a delete without changing the z-order of the
   * bricks that survived.
   *
   * @param {LevelBrick[]} bricks Bricks in their original order.
   * @returns {void}
   */
  restoreBricks(bricks) {
    const cache = new Map();

    for (const raw of bricks) {
      cache.set(raw, this.brickCache.get(raw) ?? new Brick(raw, this));
    }

    this.brickCache = cache;
    this.destroyed = new Set([...this.destroyed].filter((raw) => cache.has(raw)));
    this.index = null;
    this.write([...bricks]);
  }

  /**
   * Writes the brick array back, keeping `Item Count` honest.
   *
   * A one-item list is inlined as a bare object and has no `Item Count`; that
   * is the only shape the game reads back.
   *
   * @param {LevelBrick[]} bricks Bricks to write.
   * @returns {void}
   */
  write(bricks) {
    if (bricks.length === 0) {
      this.raw.Bricks = { __class__: 'Array' };
      return;
    }

    this.raw.Bricks =
      bricks.length === 1
        ? { __class__: 'Array', Brick: bricks[0] }
        : { __class__: 'Array', 'Item Count': bricks.length, Brick: bricks };
  }
}
