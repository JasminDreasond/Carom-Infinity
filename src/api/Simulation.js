import { Brick } from '#data/Brick.js';
import { Difficulty } from '#data/Difficulty.js';
import { Events, GAME_EVENTS } from '#data/Events.js';
import { evaluateBoolean } from '#data/Expression.js';
import { projectileAngle } from '#data/Projectile.js';
import { Random } from '#data/Random.js';
import { ScriptRuntime } from '#data/ScriptRuntime.js';
import { faceAngle, scaleOf } from '#data/Strategy.js';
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
   * @param {{ seed?: string | number, lives?: number; difficulty?: Difficulty | string | number; powerUps?: import('#data/PowerUp.js').PowerUpCatalogue; brickStyles?: Map<string, import('#data/BrickStyle.js').BrickStyle>; playerName?: string }} [options]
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
    this.bricks = buildBricks(layout, options.brickStyles);
    /** Balls in play.
     *
     * @type {Array<{ position: Vector; velocity: Vector; radius: number; stuck: boolean }>}
     */
    this.balls = [];
    /** Horizontal centre of the paddle. */
    this.paddle = BOARD.width / 2;
    /** Paddle width, changed by expand/shrink power-ups. @type {number} */
    this.paddleWidth = PLAYFIELD.paddleWidth;
    /** Paddle height. @type {number} */
    this.paddleHeight = PLAYFIELD.paddleHeight;
    /** Radius of a new ball, changed by small ball. @type {number} */
    this.ballRadius = PLAYFIELD.ballRadius;
    /** Speed of a new ball. @type {number} */
    this.ballSpeed = PLAYFIELD.ballSpeed;
    /** Whether the ball is caught by the paddle. */
    this.ballCatcher = false;
    /** Seconds the ship remains frozen by a `CPowerUpFreeze`. */
    this.freeze = 0;
    /** Active timed power-ups, keyed by name. */
    this.activePowerUps = new Map();
    /** Points scored. */
    this.score = 0;
    /** Rings collected in this round. */
    this.rings = layout.rings;
    /** Lives left. */
    this.lives = options.lives ?? 3;
    /** Bricks destroyed. */
    this.destroyed = 0;
    /** Seconds the round has been running. */
    this.elapsed = 0;
    /** Name of the player, exposed to level expressions. */
    this.playerName = options.playerName ?? '';
    /** Whether the player cleared the round. */
    this.isCleared = false;
    /** Whether the player ran out of lives. */
    this.isOver = false;
    /** Power-ups the round may drop. */
    this.powerUps = options.powerUps;
    /** Brick styles, used to score a destroyed brick. */
    this.brickStyles = options.brickStyles;
    /** Power-ups currently falling on the board. @type {string[]} */
    this.drops = [];
    /** Power-ups waiting for their delay. @type {Array<{ remaining: number; name: string; brick: import('#data/Brick.js').Brick }>} */
    this.pendingDrops = [];
    /** Projectiles fired by bricks. @type {Array<{ position: Vector; velocity: Vector; damage: number; life: number; source: import('#data/Brick.js').Brick; shot: Record<string, unknown> }>} */
    this.projectiles = [];
    /** Shots waiting for their delay. @type {Array<{ remaining: number; brick: import('#data/Brick.js').Brick; plugin: Record<string, unknown>; angle: number; speed: number }>} */
    this.pendingShots = [];
    /** Starfish spawned by `CBrickPlugInStarFish`. @type{Array<{ brick: import('#data/Brick.js').Brick; type: string; animation: unknown; offset: unknown; match: boolean }>} */
    this.starfish = [];
    /** Plug-in currently attached to the ball by a `CPowerUpAddPlugInToBall`. */
    this.ballPlugin = undefined;
    /** Weapon currently mounted by a `CPowerUpAddAccessoryToShip`. */
    this.weapon = undefined;
    /** Bricks spawned by power-ups such as `CPowerUpSaftyBumper`. @type {string[]} */
    this.spawned = [];
    /** Uses left for `CBrickInstantPowerUp` bricks with a finite `Maximum Uses`. @type {Map<import('#data/Brick.js').Brick, number>} */
    this.instantUses = new Map();
    /** Change areas that already changed their neighbourhood. @type {Set<import('#data/Brick.js').Brick>} */
    this.appliedChangeAreas = new Set();
    /** Last time an instant power-up was collected, so one touch counts once. @type {Map<import('#data/Brick.js').Brick, number>} */
    this.instantCooldown = new Map();
    /** Last brick a ball hit, so one contact only deals damage once. @type {WeakMap<object, { brick: import('#data/Brick.js').Brick; time: number }>} */
    this.recentHits = new WeakMap();
    /** Temporary ball-speed modifiers from poisoned/speed-up bricks. @type {Array<{ remaining: number; multiplier: number }>} */
    this.speedEffects = [];
    /** Explosions waiting for their style delay. @type {Array<{ brick: import('#data/Brick.js').Brick; remaining: number }>} */
    this.pendingExplosions = [];
    /**
     * Bricks scheduled by `CBrickPlugInCreateBricks`.
     *
     * @type {Array<{ remaining: number; template: LevelBrick; source: import('#data/Brick.js').Brick; style: string; suffix: string; direction: unknown; scale: unknown; copyVariables: boolean; index: number; total: number; zOrder: string }>}
     */
    this.pendingSpawns = [];
    /** Script runtime driving the round. */
    this.script = new ScriptRuntime(layout, {
      random: this.random,
      events: this.events,
      powerUps: options.powerUps,
    });

    if (options.powerUps !== undefined) layout.lottery.catalogue = options.powerUps;

    this.events.on('drop-powerup', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { brick, plugin } =
        /** @type {{ brick?: import('#data/Brick.js').Brick; plugin?: Record<string, unknown> }} */ (
          payload
        );

      if (brick !== undefined && plugin !== undefined) this.#dropPowerUpFromPlugin(brick, plugin);
    });

    this.events.on('create-bricks', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { brick, plugin } =
        /** @type {{ brick?: import('#data/Brick.js').Brick; plugin?: Record<string, unknown> }} */ (
          payload
        );

      if (brick !== undefined && plugin !== undefined) this.#scheduleBricks(brick, plugin);
    });

    this.events.on('brick-deleted', (payload) => {
      const target = /** @type {import('#data/Brick.js').Brick | undefined} */ (
        payload instanceof Brick ? payload : undefined
      );

      if (target === undefined) return;

      this.#removeLive(target);
    });

    this.events.on('brick-visibility', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { brick, visible } =
        /** @type {{ brick?: import('#data/Brick.js').Brick; visible?: boolean }} */ (payload);

      if (brick !== undefined && visible !== undefined) this.layout.setVisible(brick, visible);
    });

    this.events.on('change-brick', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { brick } = /** @type {{ brick?: import('#data/Brick.js').Brick }} */ (payload);

      if (brick === undefined) return;

      const live = this.bricks.find((candidate) => candidate.brick === brick);

      if (live === undefined) return;

      live.hits = hitsFor(brick);
      const { width, height } = brickSize(brick, this.brickStyles);
      live.width = width;
      live.height = height;
    });

    this.events.on('projectile', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { brick, plugin, kind } =
        /** @type {{ brick?: import('#data/Brick.js').Brick; plugin?: Record<string, unknown>; kind?: string }} */ (
          payload
        );

      if (brick !== undefined && plugin !== undefined) {
        this.#fireProjectile(brick, plugin, kind ?? 'fire');
      }
    });

    this.events.on('script-hit', (brick) => {
      if (!(brick instanceof Brick)) return;

      if (brick.type === 'CBrickChangeArea') {
        this.#applyChangeArea(brick);
      } else if (brick.type === 'CBrickFactory') {
        this.#spawnFromFactory(brick);
      } else if (brick.type === 'CBrickTrappedBall') {
        this.#releaseTrappedBall(brick);
      } else if (brick.type === 'CBrickBallFactory') {
        this.#spawnBalls(brick, 1);
        this.script.destroy(brick);
      } else if (brick.type === 'CBrickOnOff' || brick.type === 'CBrickSwitch') {
        const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
        const active = Number(raw.Activated ?? 0) === 0 ? 1 : 0;

        raw.Activated = active;
        this.events.emit('switch', { brick, active: active === 1 });
      } else if (brick.type === 'CBrickSlayer') {
        const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));

        if (Number(raw['Destruction Enabled'] ?? 1) === 0) raw['Destruction Enabled'] = 1;
      }
    });

    this.events.on('speed-up', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { multiplier, duration } = /** @type {{ multiplier?: number; duration?: number }} */ (
        payload
      );

      this.#applySpeedModifier(multiplier, duration);
    });

    this.events.on('poisoned', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const { multiplier, duration } = /** @type {{ multiplier?: number; duration?: number }} */ (
        payload
      );

      this.#applySpeedModifier(multiplier, duration);
    });

    this.events.on('starfish', (payload) => {
      if (payload === null || typeof payload !== 'object') return;

      const entry =
        /** @type {{ brick?: import('#data/Brick.js').Brick; type?: string; animation?: unknown; offset?: unknown; match?: boolean }} */ (
          payload
        );

      if (entry.brick === undefined) return;
      if (entry.type === 'No Starfish - Just Play An Effect') return;

      this.starfish.push({
        brick: entry.brick,
        type: entry.type ?? 'Automatic',
        animation: entry.animation,
        offset: entry.offset ?? [0, 0],
        match: entry.match === true,
      });
    });

    this.events.on(GAME_EVENTS.BrickDestroyed, (payload) => {
      const target =
        payload instanceof Brick
          ? payload
          : /** @type {{ brick?: import('#data/Brick.js').Brick } | undefined} */ (payload)?.brick;

      if (target === undefined) return;

      const live = this.#removeLive(target);

      if (live === undefined) return;

      this.destroyed += 1;
      this.score += this.brickStyles?.get(target.style)?.score ?? 100;

      if (target.type === 'CBrickCoin') {
        this.rings += 1;
        this.layout.rings = this.rings;
        this.events.emit('ring', { brick: target, total: this.rings });
      }

      this.#dropPowerUp(target);

      if (target.type === 'CBrickExploder') this.#queueExplosion(target);
      if (target.type === 'CBrickChangeArea') this.#applyChangeArea(target);
      if (target.type === 'CBrickSplitN') this.#splitBrick(target);

      if (target.type === 'CBrickFloatingBall') {
        this.events.emit('floating-ball', { brick: target });
      }

      if (target.type === 'CBrickStarfishGoal') {
        this.events.emit('starfish-goal', { brick: target });
      }

      if (target.type === 'CBrickPoisonousSpaceship') {
        const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (target.raw));
        const drop = raw['Power Up To Drop'];

        if (typeof drop === 'string' && drop.length > 0 && drop !== '!None') {
          this.drops.push(drop);
          this.events.emit('powerup-drop', { name: drop, brick: target });
        }

        this.events.emit('spaceship', { brick: target });
      }

      if (this.bricks.every((candidate) => !candidate.brick.isRequired)) {
        this.isCleared = true;
        this.events.emit(GAME_EVENTS.RoundCleared);
      }
    });

    this.#serve();

    for (const name of layout.automaticPowerUps) this.#applyPowerUp(name);

    this.#syncLayout();
    this.script.start();
    this.#syncLayout();
    this.events.emit(GAME_EVENTS.RoundStarted);
  }

  /**
   * Removes a live brick from the board.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick to remove.
   * @returns {import('./Simulation.js').LiveBrick | undefined} The removed entry.
   */
  #removeLive(brick) {
    const index = this.bricks.findIndex((candidate) => candidate.brick === brick);
    if (index === -1) return undefined;

    const [live] = this.bricks.splice(index, 1);
    return live;
  }

  /**
   * Schedules an exploding brick, honouring the style's `Explosion Delay`.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that exploded.
   * @returns {void}
   */
  #queueExplosion(brick) {
    const delay = this.brickStyles?.get(brick.style)?.explosionDelay ?? 0;

    if (delay > 0) {
      this.pendingExplosions.push({ brick, remaining: delay });
      return;
    }

    this.#explode(brick);
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceExplosions(dt) {
    if (this.pendingExplosions.length === 0) return;

    for (const pending of [...this.pendingExplosions]) {
      pending.remaining -= dt;
      if (pending.remaining > 0) continue;

      this.pendingExplosions.splice(this.pendingExplosions.indexOf(pending), 1);
      this.#explode(pending.brick);
    }
  }

  /**
   * Destroys every brick around an exploder.
   *
   * @param {import('#data/Brick.js').Brick} source Brick that exploded.
   * @returns {void}
   */
  #explode(source) {
    const center = source.position;
    const style = this.brickStyles?.get(source.style);
    const radiusX = style?.explosionX || 70;
    const radiusY = style?.explosionY || 70;

    for (const live of [...this.bricks]) {
      if (live.brick === source || this.layout.isDestroyed(live.brick)) continue;

      const dx = (live.brick.position.x - center.x) / Math.max(1, radiusX);
      const dy = (live.brick.position.y - center.y) / Math.max(1, radiusY);

      if (dx * dx + dy * dy > 1) continue;

      this.script.destroy(live.brick);
    }
  }

  /**
   * Applies a `CBrickChangeArea` to the bricks around it.
   *
   * @param {import('#data/Brick.js').Brick} source Change area that was hit.
   * @returns {void}
   */
  #applyChangeArea(source) {
    if (this.appliedChangeAreas.has(source)) return;

    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (source.raw));
    const style = raw['Change To Brick Style'];

    if (typeof style !== 'string' || style.length === 0 || style === '!None') return;

    this.appliedChangeAreas.add(source);

    const brickStyle = this.brickStyles?.get(source.style);
    const radiusX =
      brickStyle?.changeX || (source.style.toLowerCase().includes('small') ? 70 : 110);
    const radiusY = brickStyle?.changeY || radiusX;
    const center = source.position;
    const excluded = new Set([
      'CBrickTeleporter',
      'CBrickBallDeflector',
      'CBrickPositionMarker',
      'CBrickStarfishGoal',
    ]);

    for (const live of this.bricks) {
      if (live.brick === source || this.layout.isDestroyed(live.brick)) continue;
      if (excluded.has(live.brick.type)) continue;

      const dx = (live.brick.position.x - center.x) / Math.max(1, radiusX);
      const dy = (live.brick.position.y - center.y) / Math.max(1, radiusY);

      if (dx * dx + dy * dy > 1) continue;

      const from = live.brick.style;

      live.brick.raw['Style Sheet'] = style;
      live.hits = hitsFor(live.brick);
      this.events.emit('change-brick', {
        brick: live.brick,
        from,
        to: style,
        plugin: source.raw,
      });
    }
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
   * Subscribes to a simulation event.
   *
   * @param {string} name Event name.
   * @param {(payload?: unknown) => void} listener Callback.
   * @returns {() => void} Unsubscribe callback.
   */
  on(name, listener) {
    return this.events.on(name, listener);
  }

  /**
   * Subscribes to the next simulation event.
   *
   * @param {string} name Event name.
   * @param {(payload?: unknown) => void} listener Callback.
   * @returns {() => void} Unsubscribe callback.
   */
  once(name, listener) {
    return this.events.once(name, listener);
  }

  /**
   * Unsubscribes from a simulation event.
   *
   * @param {string} name Event name.
   * @param {(payload?: unknown) => void} listener Callback.
   * @returns {void}
   */
  off(name, listener) {
    this.events.off(name, listener);
  }

  /**
   * Emits a simulation event.
   *
   * @param {string} name Event name.
   * @param {unknown} [payload] Event payload.
   * @returns {number} How many listeners ran.
   */
  emit(name, payload) {
    return this.events.emit(name, payload);
  }

  /**
   * Puts a ball on the paddle.
   *
   * @returns {void}
   */
  #serve() {
    this.balls = [
      {
        position: new Vector(this.paddle, PLAYFIELD.paddleY - this.ballRadius - 1),
        velocity: new Vector(0, 0),
        radius: this.ballRadius,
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
    if (this.freeze > 0) return;

    const half = this.paddleWidth / 2;
    this.paddle = Math.min(BOARD.width - half, Math.max(half, x));
  }

  /**
   * Launches the ball, if it is still on the paddle.
   *
   * @returns {boolean} `true` when a ball was launched.
   */
  launch() {
    const ball = this.balls.find((candidate) => candidate.stuck);
    if (ball === undefined) return false;

    // The retail game launches at a shallow angle, never straight up: a
    // vertical ball never reaches the corners.
    const angle = this.random.float(-Math.PI / 3, -Math.PI / 6);

    ball.stuck = false;
    ball.velocity = new Vector(Math.cos(angle) * this.ballSpeed, Math.sin(angle) * this.ballSpeed);

    if (this.ballCatcher) this.ballCatcher = false;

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
    if (this.isFinished || !(seconds > 0)) return;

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
    this.freeze = Math.max(0, this.freeze - dt);
    this.script.update(dt);
    this.#advanceSpawns(dt);
    this.#advanceDrops(dt);
    this.#advanceExplosions(dt);
    this.#advanceSpeedEffects(dt);
    this.#advanceShots(dt);
    this.#advanceProjectiles(dt);
    this.#advancePowerUps(dt);
    this.#syncLayout();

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

    const before = this.balls.length;

    this.balls = this.balls.filter((ball) => ball.position.y - ball.radius <= BOARD.height);

    if (before > 0 && this.balls.length === 0) this.#loseBall();

    this.#syncLayout();
  }

  /**
   * Mirrors the simulation state onto the round so expressions read the same
   * numbers the renderer draws.
   *
   * @returns {void}
   */
  #syncLayout() {
    const ball = this.balls[0];

    this.layout.score = this.score;
    this.layout.lives = this.lives;
    this.layout.elapsed = this.elapsed;
    this.layout.playerName = this.playerName;
    this.layout.balls = this.balls.length;
    this.layout.movingBalls = this.balls.filter((candidate) => !candidate.stuck).length;
    this.layout.ballPosition = ball?.position.clone() ?? new Vector();
    this.layout.shipPosition = new Vector(this.paddle, PLAYFIELD.paddleY);
    this.layout.paddleWidth = this.paddleWidth;
    this.layout.paddleHeight = this.paddleHeight;
    this.layout.ballRadius = this.ballRadius;
    this.layout.ballCatcher = this.ballCatcher;
    this.layout.freeze = this.freeze;
    this.layout.activePowerUps = this.activePowerUps;
    this.layout.ball = ball
      ? {
          angle: (Math.atan2(ball.velocity.y, ball.velocity.x) * 180) / Math.PI,
          speed: Math.hypot(ball.velocity.x, ball.velocity.y),
        }
      : { angle: 0, speed: 0 };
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
   * @param {{ position: Vector; velocity: Vector; radius: number; stuck: boolean }} ball Ball to move.
   * @returns {void}
   */
  #bounceOffPaddle(ball) {
    const half = this.paddleWidth / 2;
    const top = PLAYFIELD.paddleY - this.paddleHeight / 2;

    if (ball.velocity.y <= 0) return;
    if (ball.position.y + ball.radius < top) return;
    if (ball.position.y - ball.radius > top + this.paddleHeight) return;
    if (Math.abs(ball.position.x - this.paddle) > half + ball.radius) return;

    const offset = (ball.position.x - this.paddle) / half;
    const angle = (Math.min(1, Math.max(-1, offset)) * Math.PI) / 3;
    const speed = Math.hypot(ball.velocity.x, ball.velocity.y) || this.ballSpeed;

    ball.position = new Vector(ball.position.x, top - ball.radius);
    ball.velocity = new Vector(Math.sin(angle) * speed, -Math.abs(Math.cos(angle) * speed));

    if (this.ballCatcher) {
      ball.stuck = true;
      ball.velocity = new Vector(0, 0);
    }

    this.layout.shipBounces += 1;
    this.events.emit('paddle', ball.position);
  }

  /**
   * Which edge of a brick a ball is touching.
   *
   * @param {LiveBrick} brick Live brick being hit.
   * @param {{ position: Vector; radius: number }} ball Ball that hit it.
   * @returns {'top' | 'bottom' | 'left' | 'right'} The touched edge.
   */
  #hitSide(brick, ball) {
    const dx = ball.position.x - brick.brick.position.x;
    const dy = ball.position.y - brick.brick.position.y;
    const overlapX = brick.width / 2 + ball.radius - Math.abs(dx);
    const overlapY = brick.height / 2 + ball.radius - Math.abs(dy);

    if (overlapX < overlapY) return dx > 0 ? 'right' : 'left';

    return dy > 0 ? 'bottom' : 'top';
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
      const position = brick.brick.position;
      const box = {
        x: position.x - brick.width / 2,
        y: position.y - brick.height / 2,
        width: brick.width,
        height: brick.height,
      };

      if (!touches(ball, box)) continue;

      const recent = this.recentHits.get(ball);

      if (
        recent !== undefined &&
        recent.brick === brick.brick &&
        this.elapsed - recent.time < 0.05
      ) {
        continue;
      }

      if (brick.brick.type === 'CBrickShredder') {
        ball.position = new Vector(ball.position.x, BOARD.height + ball.radius + 1);
        this.events.emit('shredder', { brick: brick.brick, ball });
        return;
      }

      if (brick.brick.type === 'CBrickTeleporter') {
        this.script.hit(brick.brick);
        this.#teleportBall(ball, brick.brick);
        return;
      }

      this.recentHits.set(ball, { brick: brick.brick, time: this.elapsed });

      if (brick.brick.type === 'CBrickInstantPowerUp') {
        this.script.hit(brick.brick);
        this.#applyInstantPowerUp(brick.brick);
        ball.velocity = new Vector(ball.velocity.x, -ball.velocity.y);
        return;
      }

      if (brick.brick.type === 'CBrickMagnetic') {
        const raw = /** @type {Record<string, unknown>} */ (
          /** @type {unknown} */ (brick.brick.raw)
        );
        raw.Activated = Number(raw.Activated ?? 0) === 0 ? 1 : 0;
        this.script.hit(brick.brick);
        this.events.emit('magnetic', { brick: brick.brick, activated: raw.Activated === 1 });
        ball.velocity = new Vector(ball.velocity.x, -ball.velocity.y);
        return;
      }

      if (brick.brick.type === 'CBrickConcussion') {
        const raw = /** @type {Record<string, unknown>} */ (
          /** @type {unknown} */ (brick.brick.raw)
        );
        const style = this.brickStyles?.get(brick.brick.style);
        const multiplier = Number(raw['Force Multiplier'] ?? 1) || 1;

        this.script.hit(brick.brick);
        ball.velocity = new Vector(-ball.velocity.x * multiplier, -ball.velocity.y * multiplier);
        this.events.emit('concussion', {
          brick: brick.brick,
          multiplier,
          ball,
          radiusX: style?.concussionX ?? 0,
          radiusY: style?.concussionY ?? 0,
          delay: style?.concussionDelay ?? 0,
          forceAtWaveCenter: style?.forceAtWaveCenter ?? 0,
          forceAtWaveEdge: style?.forceAtWaveEdge ?? 0,
        });
        return;
      }

      if (brick.brick.type === 'CBrickNudge') {
        const style = this.brickStyles?.get(brick.brick.style);

        if (style?.nudgeSound) {
          this.events.emit('sound', {
            sound: style.nudgeSound,
            brick: brick.brick,
            volume: 100,
            pitch: 100,
          });
        }

        this.events.emit('nudge', { brick: brick.brick, ball });
      }

      if (brick.brick.type === 'CBrickRail') {
        const style = this.brickStyles?.get(brick.brick.style);

        this.events.emit('rail', {
          brick: brick.brick,
          ball,
          direction: style?.moveDirection ?? '',
          sound: style?.moveSound ?? '',
        });
      }

      if (brick.brick.type === 'CBrickSpeedChange') {
        const raw = /** @type {Record<string, unknown>} */ (
          /** @type {unknown} */ (brick.brick.raw)
        );
        const style = this.brickStyles?.get(brick.brick.style);
        const decelerate = brick.brick.style.toLowerCase().includes('decelerator');
        const duration = Number(raw['Speed Boost Time'] ?? 0) || 0;
        const multiplier = style?.multiplier ?? (decelerate ? 0.8 : 1.25);

        this.script.hit(brick.brick);
        this.#applySpeedModifier(multiplier, duration);

        if (style?.sound) {
          this.events.emit('sound', {
            sound: style.sound,
            brick: brick.brick,
            volume: 100,
            pitch: 100,
          });
        }

        ball.velocity = new Vector(ball.velocity.x, -ball.velocity.y);
        return;
      }

      ball.velocity = new Vector(ball.velocity.x, -ball.velocity.y);
      this.events.emit(GAME_EVENTS.BrickHit, brick.brick);

      if (
        brick.brick.type === 'CBrickFactory' ||
        brick.brick.type === 'CBrickTrappedBall' ||
        brick.brick.type === 'CBrickBallFactory' ||
        brick.brick.type === 'CBrickOnOff' ||
        brick.brick.type === 'CBrickSwitch'
      ) {
        this.script.hit(brick.brick);
        return;
      }

      if (brick.brick.type === 'CBrickNHitSide') {
        const side = this.#hitSide(brick, ball);
        const edge = this.brickStyles?.get(brick.brick.style)?.[side];

        if (edge === 'Nearly Indestructible Edge' || edge === 'Indestructible Edge') {
          this.script.hit(brick.brick);
          return;
        }
      }

      if (brick.brick.type === 'CBrickSlayer') {
        const raw = /** @type {Record<string, unknown>} */ (
          /** @type {unknown} */ (brick.brick.raw)
        );

        if (Number(raw['Destruction Enabled'] ?? 1) === 0) {
          raw['Destruction Enabled'] = 1;
          return;
        }
      }

      if (!Number.isFinite(brick.hits)) {
        this.script.hit(brick.brick);
        return;
      }

      if (this.script.hit(brick.brick)) return;

      brick.hits -= 1;

      if (brick.hits > 0) return;

      this.script.destroy(brick.brick);
      return;
    }
  }

  /**
   * Moves a ball from one teleporter to its matching exit.
   *
   * @param {{ position: Vector; velocity: Vector; radius: number }} ball Ball to move.
   * @param {import('#data/Brick.js').Brick} source Teleporter that was hit.
   * @returns {void}
   */
  #teleportBall(ball, source) {
    const style = source.style;
    const sourceStyle = this.brickStyles?.get(style);

    if (sourceStyle?.teleporterType === 'Exit') return;
    if (sourceStyle?.teleporterType === '' && /exit/i.test(style) && !/enter/i.test(style)) {
      return;
    }

    const counterpart = /enter/i.test(style)
      ? style.replace(/enter/i, (value) => (value[0] === 'E' ? 'Exit' : 'exit'))
      : /exit/i.test(style)
        ? style.replace(/exit/i, (value) => (value[0] === 'E' ? 'Enter' : 'enter'))
        : undefined;

    const target = this.bricks.find((live) => {
      if (live.brick === source || live.brick.type !== 'CBrickTeleporter') return false;
      if (sourceStyle?.teleporterGroup) {
        const targetStyle = this.brickStyles?.get(live.brick.style);

        if (targetStyle?.teleporterGroup === sourceStyle.teleporterGroup) {
          return targetStyle.teleporterType !== sourceStyle.teleporterType;
        }
      }

      return counterpart !== undefined && live.brick.style === counterpart;
    });

    if (target === undefined) return;

    ball.position = target.brick.position.clone();

    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (source.raw));
    const forced = raw['Force Launch Angle'];
    const angle =
      forced === null || forced === undefined || forced === '' || forced === 'none'
        ? Number.NaN
        : Number(forced);

    if (Number.isFinite(angle)) {
      const speed = Math.hypot(ball.velocity.x, ball.velocity.y) || this.ballSpeed;
      const radians = (angle * Math.PI) / 180;

      ball.velocity = new Vector(Math.cos(radians) * speed, Math.sin(radians) * speed);
    }

    this.events.emit('teleport', { from: source, to: target.brick, ball });
  }

  /**
   * Applies a temporary speed modifier to every ball.
   *
   * @param {number | undefined} multiplier Speed multiplier.
   * @param {number | undefined} duration Seconds before the modifier expires.
   * @returns {void}
   */
  #applySpeedModifier(multiplier, duration) {
    const factor = Number(multiplier);

    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;

    this.ballSpeed *= factor;

    for (const ball of this.balls) {
      ball.velocity = new Vector(ball.velocity.x * factor, ball.velocity.y * factor);
    }

    if (Number.isFinite(duration) && Number(duration) > 0) {
      this.speedEffects.push({ remaining: Number(duration), multiplier: factor });
    }
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceSpeedEffects(dt) {
    if (this.speedEffects.length === 0) return;

    for (const effect of [...this.speedEffects]) {
      effect.remaining -= dt;
      if (effect.remaining > 0) continue;

      this.speedEffects.splice(this.speedEffects.indexOf(effect), 1);
      this.ballSpeed /= effect.multiplier;

      for (const ball of this.balls) {
        ball.velocity = new Vector(
          ball.velocity.x / effect.multiplier,
          ball.velocity.y / effect.multiplier,
        );
      }
    }
  }

  /**
   * Releases a ball trapped inside a `CBrickTrappedBall`.
   *
   * @param {import('#data/Brick.js').Brick} brick Trapped-ball brick.
   * @returns {void}
   */
  #releaseTrappedBall(brick) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
    const degrees = Number(raw['Starting Angle'] ?? -90) || -90;
    const speed = Math.max(1, Number(raw['Starting Speed'] ?? this.ballSpeed) || this.ballSpeed);
    const angle = (degrees * Math.PI) / 180;

    this.balls.push({
      position: brick.position,
      velocity: new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed),
      radius: this.ballRadius,
      stuck: false,
    });
    this.script.destroy(brick);
  }

  /**
   * Spawns balls from a `CBrickBallFactory`.
   *
   * @param {import('#data/Brick.js').Brick} brick Factory brick.
   * @param {number} fallback Fallback count.
   * @returns {void}
   */
  #spawnBalls(brick, fallback) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
    const style = this.brickStyles?.get(brick.style);
    const requested = Number(
      raw['Balls To Generate'] ??
        raw['Number of Balls to Generate'] ??
        style?.ballsToGenerate ??
        fallback,
    );
    const count = Number.isFinite(requested) ? Math.max(1, Math.trunc(requested)) : fallback;
    const source = this.balls[0];
    const speed = source
      ? Math.hypot(source.velocity.x, source.velocity.y) || this.ballSpeed
      : this.ballSpeed;
    const base = source ? Math.atan2(source.velocity.y, source.velocity.x) : -Math.PI / 2;

    if (style?.generateSound) {
      this.events.emit('sound', {
        sound: style.generateSound,
        brick,
        volume: 100,
        pitch: 100,
      });
    }

    for (let index = 0; index < count; index += 1) {
      const angle = base + ((index - (count - 1) / 2) * Math.PI) / 6;

      this.balls.push({
        position: brick.position,
        velocity: new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed),
        radius: this.ballRadius,
        stuck: false,
      });
    }
  }

  /**
   * Spawns one brick from a `CBrickFactory` and returns whether it did.
   *
   * @param {import('#data/Brick.js').Brick} factory Factory that was hit.
   * @returns {boolean} `true` when a brick was spawned.
   */
  #spawnFromFactory(factory) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (factory.raw));
    const remaining =
      this.instantUses.get(factory) ?? Number(raw['Number of bricks to generate'] ?? 20);

    if (!Number.isFinite(remaining) || remaining <= 0) return false;

    const template = raw['Generate Brick Details'];
    const style = raw['Generate Brick Style'];

    if (template === null || typeof template !== 'object' || Array.isArray(template)) {
      return false;
    }

    const copy = /** @type {LevelBrick} */ (structuredClone(template));

    copy['Brick Position'] = [factory.position.x, factory.position.y];

    if (typeof style === 'string' && style.length > 0) copy['Style Sheet'] = style;

    const brick = this.layout.addBrick(copy);
    const { width, height } = brickSize(brick, this.brickStyles);

    this.bricks.push({
      brick,
      x: factory.position.x - width / 2,
      y: factory.position.y - height / 2,
      width,
      height,
      hits: hitsFor(brick),
    });
    this.instantUses.set(factory, remaining - 1);
    this.script.startBrick(brick);
    this.events.emit('factory', { factory, brick, remaining: remaining - 1 });

    return true;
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

    this.#applyPowerUp(drop);
    this.events.emit(GAME_EVENTS.PowerUpCollected, drop);
    return drop;
  }

  /**
   * Applies the effect of one power-up.
   *
   * @param {string} name Power-up name.
   * @returns {void}
   */
  #applyPowerUp(name) {
    const powerUp = this.powerUps?.get(name);
    const type = powerUp?.type ?? name;
    const duration = type === 'CPowerUpFreeze' ? (powerUp?.freezeSeconds ?? 3) : 0;

    this.activePowerUps.set(name, {
      name,
      type,
      duration,
      remaining: duration,
    });
    this.events.emit('powerup', { name, powerUp, type });

    if (powerUp?.plugin !== undefined) this.ballPlugin = powerUp.plugin;

    switch (type) {
      case 'CPowerUpExpandPaddle':
        this.paddleWidth = Math.min(220, this.paddleWidth * 1.5);
        break;

      case 'CPowerUpShrinkPaddle':
        this.paddleWidth = Math.max(36, this.paddleWidth / 1.5);
        break;

      case 'CPowerUpExtraBall':
        this.lives += 1;
        break;

      case 'CPowerUpSplitBall':
        this.#splitBalls({
          count: powerUp?.ballCount,
          angleRange: powerUp?.angleRange,
          positionRange: powerUp?.positionRange,
        });
        break;

      case 'CPowerUpFast':
        this.#scaleBallSpeed(powerUp?.speed ?? 1.35);
        break;

      case 'CPowerUpSlow':
        this.#scaleBallSpeed(powerUp?.speed ?? 0.74);
        break;

      case 'CPowerUpSmallBall':
        this.ballRadius = Math.max(3, this.ballRadius * 0.75);

        for (const ball of this.balls) ball.radius = this.ballRadius;
        break;

      case 'CPowerUpBallCatcher':
        this.ballCatcher = true;
        break;

      case 'CPowerUpFreeze':
        this.freeze = powerUp?.freezeSeconds ?? 3;
        break;

      case 'CPowerUpSaftyBumper':
      case 'CPowerUpShipHelper':
        if (powerUp?.brickToSpawn !== undefined) {
          this.spawned.push(powerUp.brickToSpawn);
          this.events.emit('spawn', { brick: powerUp.brickToSpawn, source: name });
        }
        break;

      case 'CPowerUpAddPlugInToBall':
      case 'CPowerUpDischargeableBall':
        this.ballPlugin = powerUp?.plugin ?? powerUp?.raw ?? null;
        break;

      case 'CPowerUpAddAccessoryToShip':
        this.weapon = powerUp?.accessory ?? powerUp?.shot ?? powerUp?.raw ?? null;
        break;

      case 'CPowerUpNormalBall':
        this.ballPlugin = undefined;
        this.ballRadius = PLAYFIELD.ballRadius;
        this.ballSpeed = PLAYFIELD.ballSpeed;
        this.speedEffects = [];

        for (const ball of this.balls) {
          const speed = Math.hypot(ball.velocity.x, ball.velocity.y);

          ball.radius = this.ballRadius;
          if (speed > 0) {
            ball.velocity = new Vector(
              (ball.velocity.x / speed) * this.ballSpeed,
              (ball.velocity.y / speed) * this.ballSpeed,
            );
          }
        }
        break;

      case 'CPowerUpNormalShip':
        this.paddleWidth = PLAYFIELD.paddleWidth;
        this.ballRadius = PLAYFIELD.ballRadius;
        this.ballCatcher = false;
        this.freeze = 0;
        this.weapon = undefined;

        for (const ball of this.balls) ball.radius = this.ballRadius;

        this.activePowerUps.clear();
        break;

      case 'CPowerUpBomb':
        this.events.emit('bomb', { name, powerUp });
        break;

      case 'CPowerUpProbe':
      case 'CPowerUpNuclearBeam':
      case 'CPowerUpShipSpecialty':
      case 'CPowerUpShipHelper':
        this.events.emit('special', { name, type, powerUp });
        break;

      default:
        break;
    }
  }

  /**
   * Advances timed power-ups and removes the expired ones.
   *
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advancePowerUps(dt) {
    for (const [name, effect] of [...this.activePowerUps]) {
      if (!(effect.remaining > 0)) continue;

      effect.remaining -= dt;

      if (effect.remaining <= 0) {
        this.activePowerUps.delete(name);

        if (effect.type === 'CPowerUpFreeze') this.freeze = 0;
      }
    }
  }

  /**
   * @param {number} factor Speed multiplier.
   * @returns {void}
   */
  #scaleBallSpeed(factor) {
    this.ballSpeed *= factor;

    for (const ball of this.balls) {
      ball.velocity = new Vector(ball.velocity.x * factor, ball.velocity.y * factor);
    }
  }

  /**
   * Adds the balls a `CPowerUpSplitBall` document describes.
   *
   * @param {{ count?: number; angleRange?: number; positionRange?: number }} [options] Split settings.
   * @returns {void}
   */
  #splitBalls(options = {}) {
    const source = this.balls[0];

    if (source === undefined) return;

    const count = Math.max(2, Math.trunc(options.count ?? 3));
    const angleRange = Math.max(0, options.angleRange ?? Math.PI / 3);
    const positionRange = Math.max(0, options.positionRange ?? 0);
    const speed = Math.hypot(source.velocity.x, source.velocity.y) || this.ballSpeed;
    const base = Math.atan2(source.velocity.y, source.velocity.x);

    for (let index = 0; index < count; index += 1) {
      if (index === 0) continue;

      const t = count === 1 ? 0 : index / (count - 1) - 0.5;
      const angle = base + t * angleRange;
      const offset = positionRange * t;
      const normal = angle + Math.PI / 2;

      this.balls.push({
        position: new Vector(
          source.position.x + Math.cos(normal) * offset,
          source.position.y + Math.sin(normal) * offset,
        ),
        velocity: new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed),
        radius: this.ballRadius,
        stuck: false,
      });
    }
  }

  /**
   * Applies a `CBrickInstantPowerUp` to the ball and consumes one use.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was hit.
   * @returns {void}
   */
  #applyInstantPowerUp(brick) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
    const name = typeof raw['Power-Up'] === 'string' ? raw['Power-Up'] : undefined;
    const last = this.instantCooldown.get(brick) ?? Number.NEGATIVE_INFINITY;

    if (this.elapsed - last < 0.1) return;
    this.instantCooldown.set(brick, this.elapsed);

    if (name !== undefined && name.length > 0 && name !== '!None') {
      this.#applyPowerUp(name);
      this.events.emit(GAME_EVENTS.PowerUpCollected, name);
    }

    const maximumRaw = raw['Maximum Uses'];
    const unlimited =
      typeof maximumRaw === 'string' && /^(unlimited|infinite)$/i.test(maximumRaw.trim());
    const maximum = Number(maximumRaw);

    if (unlimited) return;

    if (Number.isFinite(maximum) && maximum > 0) {
      const remaining = (this.instantUses.get(brick) ?? maximum) - 1;

      this.instantUses.set(brick, remaining);
      if (remaining > 0) {
        this.events.emit('instant-powerup', { brick, name, remaining });
        return;
      }
    }

    this.script.destroy(brick);
  }

  /**
   * Spawns the children of a `CBrickSplitN` brick.
   *
   * @param {import('#data/Brick.js').Brick} brick Brick that was destroyed.
   * @returns {void}
   */
  #splitBrick(brick) {
    const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));
    const list = raw['Child to Spawn'] ?? raw.Children ?? raw.Child;
    const children = Array.isArray(list) ? list : list === undefined ? [] : [list];

    for (const child of children) {
      if (child === null || typeof child !== 'object' || Array.isArray(child)) continue;

      const copy = /** @type {LevelBrick} */ (structuredClone(child));

      if (typeof copy.__class__ !== 'string') continue;
      if (!Array.isArray(copy['Brick Position'])) {
        copy['Brick Position'] = [brick.position.x, brick.position.y];
      }

      const spawned = this.layout.addBrick(copy);
      const { width, height } = brickSize(spawned, this.brickStyles);

      this.bricks.push({
        brick: spawned,
        x: spawned.position.x - width / 2,
        y: spawned.position.y - height / 2,
        width,
        height,
        hits: hitsFor(spawned),
      });
      this.script.startBrick(spawned);
    }

    this.events.emit('split', { brick, children: children.length });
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
      // Applied when the ball touches the brick, not when it is destroyed.
      return;
    } else if (brick.type === 'CBrickPowerup') {
      name = this.#pickPowerUp(raw, true);
    } else if (brick.type === 'CBrickLottery') {
      const rawIndex = raw['Power-Up List Start Index'];
      const index = Number(rawIndex ?? 0);
      const group =
        rawIndex === undefined || rawIndex === null
          ? 'Random'
          : typeof rawIndex === 'string' && !/^\d+$/.test(rawIndex)
            ? rawIndex
            : this.layout.lottery.groupAt(Number.isFinite(index) ? index : 0);

      const options = {
        disallowed: this.#disallowedPowerUps(raw),
        allowLevelBreakers:
          this.layout.allowsLevelBreakers && Number(raw['Disallowed Level Breakers'] ?? 0) === 0,
      };

      if (group === 'Random' || group === 'Start Off' || group === undefined) {
        name = this.powerUps?.draw(this.random, options)?.name;
      } else if (group !== undefined) {
        name = this.layout.lottery.draw(group, this.random, options);
      }
    }

    if (name === undefined || name.length === 0 || name === '!None') return;

    this.drops.push(name);
    this.events.emit('powerup-drop', { name, brick });
  }

  /**
   * Schedules the bricks a `CBrickPlugInCreateBricks` node asks for.
   *
   * @param {import('#data/Brick.js').Brick} source Brick that owns the plug-in.
   * @param {Record<string, unknown>} plugin Plug-in node.
   * @returns {void}
   */
  #scheduleBricks(source, plugin) {
    let template = plugin['Create Brick Details'];

    if (typeof template === 'string') {
      template = template.length > 0 ? this.layout.find(template)?.raw : undefined;
    }

    if (template === null || typeof template !== 'object' || Array.isArray(template)) return;

    const rawCount = plugin['Number Of Bricks To Create'];
    const requested =
      rawCount !== null && typeof rawCount === 'object'
        ? Number(this.layout.evaluate?.(rawCount, source))
        : Number(rawCount ?? 1);
    const count = Number.isFinite(requested) ? Math.max(0, Math.trunc(requested)) : 1;

    if (count === 0) return;

    const first = Math.max(0, Number(plugin['Delay Before First Creation'] ?? 0) || 0);
    const between = Math.max(0, Number(plugin['Delay Between Each Creation'] ?? 0) || 0);
    const style =
      typeof plugin['Create Brick Style'] === 'string' ? plugin['Create Brick Style'] : '';
    const suffix =
      typeof plugin['Name Suffix'] === 'string'
        ? plugin['Name Suffix']
        : plugin['Name Suffix'] !== null && typeof plugin['Name Suffix'] === 'object'
          ? String(this.layout.evaluate?.(plugin['Name Suffix'], source) ?? '')
          : '';

    for (let index = 0; index < count; index += 1) {
      this.pendingSpawns.push({
        remaining: first + index * between,
        template: /** @type {LevelBrick} */ (structuredClone(template)),
        source,
        style,
        suffix,
        direction: plugin.Direction,
        scale: plugin.Scale,
        copyVariables: Number(plugin['Copy Local Variabled Onto Created Brick'] ?? 0) !== 0,
        index,
        total: count,
        zOrder: typeof plugin['Z Order'] === 'string' ? plugin['Z Order'] : 'Create In Front',
      });
    }
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceSpawns(dt) {
    if (this.pendingSpawns.length === 0) return;

    const ready = [];

    for (const spawn of [...this.pendingSpawns]) {
      spawn.remaining -= dt;

      if (spawn.remaining > 0) continue;

      this.pendingSpawns.splice(this.pendingSpawns.indexOf(spawn), 1);
      ready.push(spawn);
    }

    for (const spawn of ready) {
      const position = spawn.source.position;
      const copy = spawn.template;

      copy['Brick Position'] = [position.x, position.y];
      if (spawn.style.length > 0) copy['Style Sheet'] = spawn.style;
      if (spawn.suffix.length > 0) copy.Name = `${copy.Name ?? ''}${spawn.suffix}`;

      if (spawn.direction !== undefined) {
        const direction = /** @type {FaceAngle | undefined} */ (spawn.direction);
        const target =
          direction && 'Target' in direction && direction.Target
            ? this.layout.find(String(direction.Target.Name ?? ''))
            : undefined;
        const angle = faceAngle(direction, {
          angle: Number(copy.Rotate ?? 0),
          origin: position,
          target: target?.position,
        });

        if (Number.isFinite(angle)) copy.Rotate = angle;
      }

      let distance;

      if (
        spawn.scale !== null &&
        typeof spawn.scale === 'object' &&
        /** @type {ReflexiveObject} */ (spawn.scale).__class__ === 'CScaleTypeBasedOnDistance'
      ) {
        const node = /** @type {ReflexiveObject} */ (spawn.scale);
        const reference = this.layout.positionOf(node['Reference Point'], {
          level: this.layout,
          brick: spawn.source,
        });

        distance = spawn.source.position.distanceTo(reference);
      }

      const factor = scaleOf(/** @type {ScaleType | undefined} */ (spawn.scale), {
        current: 1,
        distance,
        index: spawn.index,
        count: spawn.total,
      });

      if (Number.isFinite(factor) && factor > 0 && factor !== 1) {
        copy['Scale X'] = Number(copy['Scale X'] ?? 1) * factor;
        copy['Scale Y'] = Number(copy['Scale Y'] ?? 1) * factor;
      }

      const brick = this.layout.addBrick(copy);

      if (spawn.zOrder === 'Create In Back') {
        const list = this.layout.list();
        const index = list.indexOf(copy);

        if (index > 0) {
          list.splice(index, 1);
          list.unshift(copy);
          this.layout.write(list);
        }
      }

      const hits = hitsFor(brick);
      const { width, height } = brickSize(brick, this.brickStyles);

      if (spawn.copyVariables) {
        for (const [name, value] of spawn.source.variables) brick.setVariable(name, value);
      }

      const live = {
        brick,
        x: position.x - width / 2,
        y: position.y - height / 2,
        width,
        height,
        hits,
      };

      if (spawn.zOrder === 'Create In Back') this.bricks.unshift(live);
      else this.bricks.push(live);

      this.script.startBrick(brick);
    }
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceDrops(dt) {
    if (this.pendingDrops.length === 0) return;

    for (const drop of [...this.pendingDrops]) {
      drop.remaining -= dt;
      if (drop.remaining > 0) continue;

      this.pendingDrops.splice(this.pendingDrops.indexOf(drop), 1);
      this.drops.push(drop.name);
      this.events.emit('powerup-drop', { name: drop.name, brick: drop.brick });
    }
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick that owns the plug-in.
   * @param {Record<string, unknown>} plugin `CBrickPlugInDropPowerup` node.
   * @returns {void}
   */
  #dropPowerUpFromPlugin(brick, plugin) {
    const rawCount = Number(plugin['Number Of Power-ups To Drop'] ?? 1);
    const count = Number.isFinite(rawCount) ? Math.max(0, Math.trunc(rawCount)) : 1;
    const first = Math.max(0, Number(plugin['Delay Before First Drop'] ?? 0) || 0);
    const between = Math.max(0, Number(plugin['Delay Between Each Drop'] ?? 0) || 0);

    for (let index = 0; index < count; index += 1) {
      const name = this.#pickPowerUp(plugin, true);

      if (name === undefined || name.length === 0) continue;

      const delay = first + index * between;

      if (delay <= 0) {
        this.drops.push(name);
        this.events.emit('powerup-drop', { name, brick });
      } else {
        this.pendingDrops.push({ remaining: delay, name, brick });
      }
    }
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick that fired.
   * @param {Record<string, unknown>} plugin `CBrickPlugInFireProjectile` node.
   * @param {string} kind `fire` or `gun`.
   * @returns {void}
   */
  #fireProjectile(brick, plugin, kind) {
    const condition = plugin.Condition;

    if (
      condition !== undefined &&
      condition !== null &&
      !(typeof condition === 'string' && condition.trim().length === 0) &&
      !evaluateBoolean(condition, {
        level: this.layout,
        brick,
        variables: brick.variables,
      })
    ) {
      return;
    }

    const shotType = String(plugin['Shot Type'] ?? '');
    const sound =
      kind === 'gun'
        ? (plugin['Big Gun Shot Audio'] ?? plugin['Shot Sound'])
        : /big gun|meg-o-blaster/i.test(shotType)
          ? (plugin['Big Gun Shot Audio'] ?? plugin['Shot Sound'])
          : /stinger/i.test(shotType)
            ? (plugin['Stinger Missile Shot Audio'] ?? plugin['Shot Sound'])
            : plugin['Shot Sound'];

    if (typeof sound === 'string' && sound.length > 0 && sound !== '!None') {
      this.events.emit('sound', { sound, brick, volume: 100, pitch: 100 });
    }

    if (kind === 'gun') {
      const speed = 420;
      const angle = Number(plugin.Angle ?? 0);
      const projectile = {
        position: brick.position,
        velocity: new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed),
        damage: 1,
        life: 5,
        source: brick,
        shot: plugin,
      };

      this.projectiles.push(projectile);
      this.events.emit('shot', { brick, plugin, projectile, angle, speed });
      return;
    }

    const rawCount = Number(plugin['Number Of Projectiles To Fire'] ?? 1);
    const count = Number.isFinite(rawCount) ? Math.max(0, Math.trunc(rawCount)) : 1;
    const speed = Math.max(1, Number(plugin['Shot Speed'] ?? 400) || 400);
    const direction = /** @type {ReflexiveObject | undefined} */ (plugin.Direction);
    const target = direction?.Target
      ? this.layout.find(String(/** @type {ReflexiveObject} */ (direction.Target).Name ?? ''))
      : undefined;
    /** @type {number} */
    let angle;

    if (direction?.__class__ === 'CProjectileAngleAbsoluteAngle') {
      // Absolute projectile angles are already in standard radians.
      angle = Number(direction.Angle ?? 0);
    } else if (direction?.__class__ === 'CProjectileAngleTowardsTarget') {
      // `projectileAngle` uses 0° up / 90° right; canvas uses 0 rad right.
      const degrees = projectileAngle(/** @type {ProjectileAngle | undefined} */ (direction), {
        origin: brick.position,
        target: target?.position,
        angle: 0,
      });

      angle = ((degrees - 90) * Math.PI) / 180;
    } else {
      const current = Number(brick.raw.Rotate ?? 0);

      angle = ((Number.isFinite(current) ? current : 0) * Math.PI) / 180;
    }
    const first = Math.max(0, Number(plugin['Delay Before First Fire'] ?? 0) || 0);
    const between = Math.max(0, Number(plugin['Delay Between Each Fire'] ?? 0) || 0);
    const burst = Math.max(1, Number(plugin['Shots Per Burst'] ?? 1) || 1);
    const burstDelay = Math.max(0, Number(plugin['Delay Between Each Burst'] ?? 0) || 0);

    for (let index = 0; index < count; index += 1) {
      const delay = first + Math.floor(index / burst) * burstDelay + (index % burst) * between;

      if (delay <= 0) {
        this.#spawnProjectile(brick, plugin, angle, speed);
      } else {
        this.pendingShots.push({ remaining: delay, brick, plugin, angle, speed });
      }
    }
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceShots(dt) {
    if (this.pendingShots.length === 0) return;

    for (const shot of [...this.pendingShots]) {
      shot.remaining -= dt;
      if (shot.remaining > 0) continue;

      this.pendingShots.splice(this.pendingShots.indexOf(shot), 1);
      this.#spawnProjectile(shot.brick, shot.plugin, shot.angle, shot.speed);
    }
  }

  /**
   * @param {import('#data/Brick.js').Brick} brick Brick that fired.
   * @param {Record<string, unknown>} plugin Plug-in node.
   * @param {number} angle Angle in radians.
   * @param {number} speed Speed in pixels per second.
   * @returns {void}
   */
  #spawnProjectile(brick, plugin, angle, speed) {
    const projectile = {
      position: brick.position,
      velocity: new Vector(Math.cos(angle) * speed, Math.sin(angle) * speed),
      damage: 1,
      life: 5,
      source: brick,
      shot: plugin,
    };

    this.projectiles.push(projectile);
    this.events.emit('shot', { brick, plugin, projectile, angle, speed });
  }

  /**
   * @param {number} dt Seconds since the last step.
   * @returns {void}
   */
  #advanceProjectiles(dt) {
    if (this.projectiles.length === 0) return;

    for (const shot of [...this.projectiles]) {
      shot.life -= dt;
      shot.position = new Vector(
        shot.position.x + shot.velocity.x * dt,
        shot.position.y + shot.velocity.y * dt,
      );

      if (
        shot.life <= 0 ||
        shot.position.x < -40 ||
        shot.position.y < -40 ||
        shot.position.x > BOARD.width + 40 ||
        shot.position.y > BOARD.height + 40
      ) {
        this.projectiles.splice(this.projectiles.indexOf(shot), 1);
        continue;
      }

      for (const live of [...this.bricks]) {
        if (live.brick === shot.source) continue;

        const position = live.brick.position;

        if (
          Math.abs(shot.position.x - position.x) > live.width / 2 ||
          Math.abs(shot.position.y - position.y) > live.height / 2
        ) {
          continue;
        }

        this.projectiles.splice(this.projectiles.indexOf(shot), 1);
        this.script.hit(live.brick);

        if (Number.isFinite(live.hits)) {
          live.hits -= shot.damage;

          if (live.hits <= 0) this.script.destroy(live.brick);
        }

        break;
      }
    }
  }

  /**
   * Power-ups the round forbids a drop from producing.
   *
   * @param {Record<string, unknown>} [raw] Optional plugin node with its own disallowed list.
   * @returns {string[]} The disallowed names.
   */
  #disallowedPowerUps(raw) {
    const disallowed = new Set(this.layout.disallowedPowerUps);

    if (this.layout.disallowsAutomaticPowerUps) {
      for (const name of this.layout.automaticPowerUps) disallowed.add(name);
    }

    if (raw !== undefined) {
      const pluginDisallowed = raw['Disallowed Power-Ups'];
      const pluginList =
        pluginDisallowed !== null &&
        typeof pluginDisallowed === 'object' &&
        !Array.isArray(pluginDisallowed)
          ? /** @type {Record<string, unknown>} */ (pluginDisallowed).Disallowed
          : pluginDisallowed;

      for (const name of toNames(pluginList)) disallowed.add(name);
    }

    return [...disallowed];
  }

  /**
   * Picks one power-up from a forced list or from the catalogue.
   *
   * @param {Record<string, unknown>} raw Node with the `Forced Power-Ups` / `Disallowed` fields.
   * @param {boolean} allowRandom Whether the catalogue may be drawn.
   * @returns {string | undefined} The power-up name.
   */
  #pickPowerUp(raw, allowRandom) {
    const forced = raw['Forced Power-Ups'];
    const list =
      forced !== null && typeof forced === 'object' && !Array.isArray(forced)
        ? /** @type {Record<string, unknown>} */ (forced)['Forced Power-Up']
        : forced;
    const disallowed = new Set(this.#disallowedPowerUps(raw));
    const allowLevelBreakers =
      this.layout.allowsLevelBreakers && Number(raw['Disallowed Level Breakers'] ?? 0) === 0;
    const names = toNames(list).filter((name) => {
      if (name.length === 0 || name === '!None' || disallowed.has(name)) return false;
      if (!allowLevelBreakers && this.powerUps?.get(name)?.breaks === true) return false;

      return true;
    });

    if (names.length > 0) return this.random.pick(names);
    if (!allowRandom || this.powerUps === undefined) return undefined;

    return this.powerUps.draw(this.random, {
      disallowed: [...disallowed],
      allowLevelBreakers,
    })?.name;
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
    this.events.emit(GAME_EVENTS.BallReset);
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
 * @param {import('#data/BrickLayout.js').BrickLayout} layout Round to read.
 * @param {Map<string, import('#data/BrickStyle.js').BrickStyle>} [brickStyles] Style table.
 * @returns {LiveBrick[]} The bricks that start on the board.
 */
function buildBricks(layout, brickStyles) {
  return layout.bricks
    .filter((brick) => brick.isSpawnedByBrickLayer)
    .filter((brick) => !['CBrickPositionMarker', 'CBrickPathPolygon'].includes(brick.type))
    .map((brick) => {
      const position = brick.position;
      const { width, height } = brickSize(brick, brickStyles);

      return {
        brick,
        x: position.x - width / 2,
        y: position.y - height / 2,
        width,
        height,
        hits: hitsFor(brick),
      };
    });
}

/**
 * Measures a brick from its style's collision polygon, falling back to the
 * editor's 40x20 grid.
 *
 * @param {import('#data/Brick.js').Brick} brick Brick to measure.
 * @param {Map<string, import('#data/BrickStyle.js').BrickStyle>} [styles] Style table.
 * @returns {{ width: number; height: number }} Size in board units.
 */
function brickSize(brick, styles) {
  const collision = styles?.get(brick.style)?.collision ?? [];
  const scaleX = Math.abs(brick.scaleX || 1);
  const scaleY = Math.abs(brick.scaleY || 1);

  if (collision.length > 0) {
    const xs = collision.map(([x]) => x);
    const ys = collision.map(([, y]) => y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);

    if (width > 0 && height > 0) {
      return { width: width * scaleX, height: height * scaleY };
    }
  }

  return { width: BRICK.width * scaleX, height: BRICK.height * scaleY };
}

/**
 * @param {import('#data/Brick.js').Brick} brick Brick to inspect.
 * @returns {number} Hits the brick takes before breaking.
 */
function hitsFor(brick) {
  if (brick.type === 'CBrickNearlyIndestructible') return Number.POSITIVE_INFINITY;
  if (brick.type === 'CBrickBallDeflector') return Number.POSITIVE_INFINITY;
  if (brick.type !== 'CBrickNHitSide') return 1;

  const raw = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (brick.raw));

  return Math.max(1, Number(raw['Hit Count'] ?? 1) || 1);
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
