import { Difficulty } from '#data/Difficulty.js';
import { Events, GAME_EVENTS } from '#data/Events.js';
import { Random } from '#data/Random.js';
import { ScriptRuntime } from '#data/ScriptRuntime.js';
import { BOARD, Vector } from '#data/Vector.js';

/**
 * A headless round.
 *
 * The simulation owns the state a level has while it is being played — the
 * balls, the paddle, the bricks that are still standing — and advances it one
 * step at a time. It draws nothing and reads nothing: hand it a round and a
 * `step(dt)`, and it does the same thing in Node, in a browser or in a test.
 *
 * ```js
 * const game = Simulation.start(layout, { seed: 'run-1' });
 *
 * while (!game.isOver) {
 *   game.movePaddle(pointerX);
 *   game.step(1 / 60);
 * }
 *
 * game.score;
 * ```
 *
 * The numbers come from the level, not from the renderer: a brick is a box
 * built from `Brick Position`, `Scale X` and `Scale Y`, and the ball is a
 * circle. Everything else — the collision, the bounce, the score — is the same
 * arithmetic the game does.
 *
 * @module api/Simulation
 */

/**
 * Side of a brick at scale `1`, in board units.
 *
 * The game stores the position of a brick, not its extent, so the size of the
 * sprite is what turns one into the other. The two numbers are the ones the
 * retail brick style sheet uses for its own grid.
 */
export const BRICK = Object.freeze({ width: 40, height: 20 });

/**
 * Where the paddle and the ball start.
 */
export const PLAYFIELD = Object.freeze({
  /** Distance from the bottom edge the paddle sits at. */
  paddleY: 560,
  /** Paddle size at scale `1`. */
  paddleWidth: 80,
  paddleHeight: 14,
  /** Ball radius. */
  ballRadius: 6,
  /** Speed of the ball, in board units per second. */
  ballSpeed: 380,
});

/**
 * What the simulation knows about a brick while it is in play.
 *
 * @typedef {object} LiveBrick
 * @property {import('#data/Brick.js').Brick} brick Brick this was built from.
 * @property {number} x Left edge.
 * @property {number} y Top edge.
 * @property {number} width Width.
 * @property {number} height Height.
 * @property {number} hits Hits left before it breaks.
 */

/**
 * A round being played.
 */
export class Simulation {
  /**
   * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to play.
   * @param {{ seed?: string | number, lives?: number; difficulty?: Difficulty | string | number; powerUps?: import('#data/PowerUp.js').PowerUpCatalogue }} [options]
   *   Simulation options. `difficulty` defaults to the one the game starts on.
   */
  constructor(layout, options = {}) {
    /** Round being played. */
    this.layout = layout;
    /** Difficulty the round is played at. */
    this.difficulty = toDifficulty(options.difficulty);
    /** Generator every random event draws from. */
    this.random = new Random(options.seed ?? 'simulation');
    /** Messages the bricks send each other. */
    this.events = new Events();
    /** Bricks that are still standing. */
    this.bricks = buildBricks(layout);
    /** Balls in play.
     *
     * @type {Array<{ position: Vector; velocity: Vector; radius: number; stuck: boolean }>}
     */
    this.balls = [];
    /** Horizontal centre of the paddle. */
    this.paddle = BOARD.width / 2;
    /** Points scored. */
    this.score = 0;
    /** Lives left. */
    this.lives = options.lives ?? 3;
    /** Bricks destroyed. */
    this.destroyed = 0;
    /** Seconds the round has been running. */
    this.elapsed = 0;
    /** Whether the player cleared the round. */
    this.isCleared = false;
    /** Whether the player ran out of lives. */
    this.isOver = false;
    /** Power-ups the round may drop. */
    this.powerUps = options.powerUps;
    /** Power-ups currently falling on the board. @type {string[]} */
    this.drops = [];
    /** Script runtime driving the round. */
    this.script = new ScriptRuntime(layout, {
      random: this.random,
      events: this.events,
      powerUps: options.powerUps,
    });

    this.script.start();
    this.#serve();
  }

  /**
   * Starts a round.
   *
   * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to play.
   * @param {{ seed?: string | number, lives?: number }} [options] Simulation options.
   * @returns {Simulation} The running round.
   */
  static start(layout, options = {}) {
    return new Simulation(layout, options);
  }

  /**
   * Puts a ball on the paddle.
   *
   * @returns {void}
   */
  #serve() {
    this.balls = [
      {
        position: new Vector(this.paddle, PLAYFIELD.paddleY - PLAYFIELD.ballRadius - 1),
        velocity: new Vector(0, 0),
        radius: PLAYFIELD.ballRadius,
        stuck: true,
      },
    ];
  }

  /**
   * Moves the paddle.
   *
   * @param {number} x Centre of the paddle, in board units.
   * @returns {void}
   */
  movePaddle(x) {
    const half = PLAYFIELD.paddleWidth / 2;
    this.paddle = Math.min(BOARD.width - half, Math.max(half, x));
  }

  /**
   * Launches the ball, if it is still on the paddle.
   *
   * @returns {boolean} `true` when a ball was launched.
   */
  launch() {
    const ball = this.balls[0];
    if (ball === undefined || !ball.stuck) return false;

    // The retail game launches at a shallow angle, never straight up: a
    // vertical ball never reaches the corners.
    const angle = this.random.float(-Math.PI / 3, -Math.PI / 6);

    ball.stuck = false;
    ball.velocity = new Vector(
      Math.cos(angle) * PLAYFIELD.ballSpeed,
      Math.sin(angle) * PLAYFIELD.ballSpeed,
    );

    return true;
  }

  /**
   * Whether the round is over, either way.
   *
   * @returns {boolean} `true` when there is nothing left to do.
   */
  get isFinished() {
    return this.isCleared || this.isOver;
  }

  /**
   * The score the scoreboard shows, bonus included.
   *
   * The bonus is applied when the round ends, not on every hit: the game
   * prints `10% Medium Difficulty Bonus` over the final score, so the raw
   * points and the multiplier stay apart until then.
   *
   * @returns {number} The score.
   */
  get finalScore() {
    return this.difficulty.apply(this.score);
  }

  /**
   * Advances the simulation.
   *
   * The step is sub-divided so a slow frame cannot tunnel the ball through a
   * brick, which is the one artefact a player always notices.
   *
   * @param {number} seconds Seconds to advance.
   * @returns {void}
   */
  step(seconds) {
    if (this.isFinished) return;

    const steps = Math.max(1, Math.ceil(seconds / (1 / 240)));
    const dt = seconds / steps;

    for (let index = 0; index < steps; index += 1) {
      if (this.isFinished) return;
      this.#advance(dt);
    }
  }

  /**
   * Advances the simulation by one sub-step.
   *
   * @param {number} dt Seconds to advance.
   * @returns {void}
   */
  #advance(dt) {
    this.elapsed += dt;
    this.script.update(dt);

    for (const ball of this.balls) {
      if (ball.stuck) {
        ball.position = new Vector(this.paddle, PLAYFIELD.paddleY - ball.radius - 1);
        continue;
      }

      ball.position = new Vector(
        ball.position.x + ball.velocity.x * dt,
        ball.position.y + ball.velocity.y * dt,
      );

      this.#bounceOffWalls(ball);
      this.#bounceOffPaddle(ball);
      this.#hitBricks(ball);
    }

    if (this.balls.some((ball) => ball.position.y - ball.radius > BOARD.height)) {
      this.#loseBall();
    }
  }

  /**
   * Bounces a ball off the three walls it can reach.
   *
   * @param {{ position: Vector; velocity: Vector; radius: number }} ball Ball to move.
   * @returns {void}
   */
  #bounceOffWalls(ball) {
    if (ball.position.x - ball.radius < 0) {
      ball.position = new Vector(ball.radius, ball.position.y);
      ball.velocity = new Vector(Math.abs(ball.velocity.x), ball.velocity.y);
    } else if (ball.position.x + ball.radius > BOARD.width) {
      ball.position = new Vector(BOARD.width - ball.radius, ball.position.y);
      ball.velocity = new Vector(-Math.abs(ball.velocity.x), ball.velocity.y);
    }

    if (ball.position.y - ball.radius < 0) {
      ball.position = new Vector(ball.position.x, ball.radius);
      ball.velocity = new Vector(ball.velocity.x, Math.abs(ball.velocity.y));
    }
  }

  /**
   * Bounces a ball off the paddle.
   *
   * The horizontal position of the hit picks the angle, which is what makes
   * the game controllable: the centre sends the ball straight up, the edge
   * sends it out at 60 degrees.
   *
   * @param {{ position: Vector; velocity: Vector; radius: number }} ball Ball to move.
   * @returns {void}
   */
  #bounceOffPaddle(ball) {
    const half = PLAYFIELD.paddleWidth / 2;
    const top = PLAYFIELD.paddleY - PLAYFIELD.paddleHeight / 2;

    if (ball.velocity.y <= 0) return;
    if (ball.position.y + ball.radius < top) return;
    if (ball.position.y - ball.radius > top + PLAYFIELD.paddleHeight) return;
    if (Math.abs(ball.position.x - this.paddle) > half + ball.radius) return;

    const offset = (ball.position.x - this.paddle) / half;
    const angle = (Math.min(1, Math.max(-1, offset)) * Math.PI) / 3;
    const speed = Math.hypot(ball.velocity.x, ball.velocity.y) || PLAYFIELD.ballSpeed;

    ball.position = new Vector(ball.position.x, top - ball.radius);
    ball.velocity = new Vector(Math.sin(angle) * speed, -Math.abs(Math.cos(angle) * speed));

    this.events.emit('paddle', ball.position);
  }

  /**
   * Breaks every brick the ball is touching.
   *
   * @param {{ position: Vector; velocity: Vector; radius: number }} ball Ball to move.
   * @returns {void}
   */
  #hitBricks(ball) {
    for (let index = this.bricks.length - 1; index >= 0; index -= 1) {
      const brick = this.bricks[index];

      if (!touches(ball, brick)) continue;

      ball.velocity = new Vector(ball.velocity.x, -ball.velocity.y);
      brick.hits -= 1;
      this.script.hit(brick.brick);

      if (brick.hits > 0) {
        this.events.emit(GAME_EVENTS.BrickHit, brick.brick);
        return;
      }

      this.bricks.splice(index, 1);
      this.destroyed += 1;
      this.score += 100;
      this.script.destroy(brick.brick);
      this.#dropPowerUp(brick.brick);

      if (this.bricks.every((candidate) => !candidate.brick.isRequired)) {
        this.isCleared = true;
        this.events.emit(GAME_EVENTS.RoundCleared);
      }

      return;
    }
  }

  /**
   * Collects a falling power-up.
   *
   * @param {number} [index] Position in {@link drops}; the first one when omitted.
   * @returns {string | undefined} The power-up name, when one was collected.
   */
  collectPowerUp(index = 0) {
    const [drop] = this.drops.splice(index, 1);

    if (drop === undefined) return undefined;

    this.events.emit(GAME_EVENTS.PowerUpCollected, drop);
    return drop;
  }

  /**
   * Rolls a power-up for a destroyed brick, when its class drops one.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was destroyed.
   * @returns {void}
   */
  #dropPowerUp(brick) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
    let name;

    if (brick.type === 'CBrickInstantPowerUp') {
      name = typeof raw['Power-Up'] === 'string' ? raw['Power-Up'] : undefined;
    } else if (brick.type === 'CBrickPowerup' && this.powerUps !== undefined) {
      const forced = /** @type {Record<string, unknown> | undefined} */ (raw['Forced Power-Ups'])
        ?.String;

      if (typeof forced === 'string' && forced.length > 0) {
        name = forced;
      } else {
        const forcedList = /** @type {Record<string, unknown> | undefined} */ (
          raw['Forced Power-Ups']
        );
        const list = forcedList?.['Forced Power-Up'];
        const picked = Array.isArray(list) ? list[0] : list;

        name =
          typeof picked === 'string' && picked.length > 0
            ? picked
            : this.powerUps.draw(this.random, {
                disallowed: toNames(
                  /** @type {Record<string, unknown> | undefined} */ (raw['Disallowed Power-Ups'])
                    ?.Disallowed,
                ),
                allowLevelBreakers: Number(raw['Disallowed Level Breakers'] ?? 0) === 0,
              })?.name;
      }
    } else if (brick.type === 'CBrickLottery') {
      const index = Number(raw['Power-Up List Start Index'] ?? 0);
      const group =
        typeof raw['Power-Up List Start Index'] === 'string'
          ? raw['Power-Up List Start Index']
          : this.layout.lottery.groupAt(Number.isFinite(index) ? index : 0);

      if (group !== undefined) {
        name = this.layout.lottery.draw(group, this.random);
      }
    }

    if (name === undefined || name.length === 0) return;

    this.drops.push(name);
    this.events.emit('powerup-drop', { name, brick });
  }

  /**
   * Takes a life and serves again.
   *
   * @returns {void}
   */
  #loseBall() {
    this.lives -= 1;
    this.events.emit(GAME_EVENTS.BallLost, this.lives);

    if (this.lives <= 0) {
      this.isOver = true;
      this.events.emit(GAME_EVENTS.GameOver);
      return;
    }

    this.#serve();
  }
}

/**
 * Reads a difficulty from whatever the caller passed.
 *
 * @param {Difficulty | string | number | undefined} value Value to read.
 * @returns {Difficulty} The difficulty.
 */
function toDifficulty(value) {
  if (value instanceof Difficulty) return value;
  if (typeof value === 'string') return Difficulty.named(value);
  if (typeof value === 'number') return Difficulty.from(value);

  return Difficulty.from(undefined);
}

/**
 * Turns the bricks of a round into the boxes the simulation moves against.
 *
 * A brick the brick layer does not place is spawned by a script, so it is not
 * on the board when the round starts and must not be hittable.
 *
 * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to read.
 * @returns {LiveBrick[]} The bricks that start on the board.
 */
function buildBricks(layout) {
  return layout.bricks
    .filter((brick) => brick.isSpawnedByBrickLayer)
    .map((brick) => {
      const position = brick.position;
      const width = BRICK.width * (brick.scaleX || 1);
      const height = BRICK.height * (brick.scaleY || 1);

      return {
        brick,
        x: position.x - width / 2,
        y: position.y - height / 2,
        width,
        height,
        hits: 1,
      };
    });
}

/**
 * @param {unknown} value Single value or list.
 * @returns {string[]} The values as strings.
 */
function toNames(value) {
  if (value === undefined) return [];

  return (Array.isArray(value) ? value : [value]).map(String);
}

/**
 * Reports whether a ball is touching a box.
 *
 * @param {{ position: Vector; radius: number }} ball Ball to test.
 * @param {{ x: number; y: number; width: number; height: number }} box Box to test.
 * @returns {boolean} `true` when the two overlap.
 */
function touches(ball, box) {
  const closestX = Math.min(box.x + box.width, Math.max(box.x, ball.position.x));
  const closestY = Math.min(box.y + box.height, Math.max(box.y, ball.position.y));
  const dx = ball.position.x - closestX;
  const dy = ball.position.y - closestY;

  return dx * dx + dy * dy <= ball.radius * ball.radius;
}
