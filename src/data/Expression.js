import { Vector } from '#data/Vector.js';

/**
 * The expression language of the level editor.
 *
 * Every `CExpression*` node is a small pure function of the world: the score,
 * the position of a brick, the number of balls in play. {@link evaluate} walks
 * the tree and returns a number (or a string, for the text nodes), which is
 * what the game compares or prints.
 *
 * ```js
 * const score = evaluate(node, { level });
 * ```
 *
 * A node the interpreter does not know evaluates to `undefined` instead of
 * throwing: a level that uses a node added by a newer editor build must still
 * load, and the caller decides what a missing value means.
 *
 * @module game/Expression
 */

/**
 * The world an expression is evaluated against.
 *
 * @typedef {object} ExpressionContext
 * @property {import('#data/BrickLayout.js').BrickLayout} level Round the expression belongs to.
 * @property {import('#data/Brick.js').Brick} [brick] Brick that owns the expression.
 * @property {Map<string, number>} [variables] Local variables of `brick`.
 * @property {(name: string) => import('#data/Brick.js').Brick | undefined} [resolve]
 *   Looks a brick up by name, for the `CScriptReferenceToTarget` nodes.
 */

/**
 * The value an expression evaluates to.
 *
 * @typedef {number | string | undefined} ExpressionValue
 */

/**
 * Reports whether a value is an expression node.
 *
 * @param {unknown} value Value to test.
 * @returns {boolean} `true` when `value` is an object the interpreter can read.
 */
export function isExpression(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Evaluates an expression.
 *
 * A bare number is a constant; anything else has to be an object with a
 * `__class__` the interpreter knows.
 *
 * @param {unknown} node Expression to evaluate.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {ExpressionValue} The value, or `undefined` when it cannot be read.
 */
export function evaluate(node, context) {
  if (typeof node === 'number') return Number.isFinite(node) ? node : undefined;
  if (typeof node === 'string') return node;
  if (!isExpression(node)) return undefined;

  const value = /** @type {ReflexiveObject} */ (node);
  const handler = HANDLERS[String(value.__class__)];

  if (handler === undefined) return undefined;

  return handler(value, context);
}

/**
 * Evaluates an expression and coerces the result to a number.
 *
 * @param {unknown} node Expression to evaluate.
 * @param {ExpressionContext} context World the expression is read from.
 * @param {number} [fallback] Value used when the node is not a number.
 * @returns {number} The value, or `fallback`.
 */
export function evaluateNumber(node, context, fallback = 0) {
  const value = evaluate(node, context);

  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string') return Number(value) || fallback;

  return fallback;
}

/**
 * Evaluates an expression as a boolean, the way the game does (`0` is false).
 *
 * @param {unknown} node Expression to evaluate.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {boolean} The truthiness of the value.
 */
export function evaluateBoolean(node, context) {
  return evaluateNumber(node, context) !== 0;
}

/**
 * Resolves a `CScriptReferenceToTarget` to the brick it names.
 *
 * @param {unknown} reference Reference node.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {import('#data/Brick.js').Brick | undefined} The brick, when it exists.
 */
export function resolveTarget(reference, context) {
  if (!isExpression(reference)) return undefined;

  const name = /** @type {ReflexiveObject} */ (reference).Name;
  if (typeof name !== 'string' || name.length === 0) return undefined;

  // `This` and `ThisBrick` are the two spellings the editor writes for the
  // brick that owns the expression. They are not brick names, so the round
  // index can never resolve them.
  const normalized = name.trim().toLowerCase();
  if (normalized === 'this' || normalized === 'thisbrick') {
    return context.brick ?? context.resolve?.(name);
  }

  return context.resolve?.(name);
}

/**
 * Reads the brick a `Brick` reference points at, falling back to the brick
 * that owns the expression when the node does not carry one.
 *
 * @param {ReflexiveObject} node Node with an optional `Brick` reference.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {import('#data/Brick.js').Brick | undefined} The target brick.
 */
function brickOf(node, context) {
  if (node.Brick === undefined) return context.brick;

  return resolveTarget(node.Brick, context) ?? context.brick;
}

/**
 * Reads a boolean flag from a script node.
 *
 * @param {unknown} value Raw value.
 * @returns {boolean} The flag.
 */
function flag(value) {
  return Number(value ?? 0) !== 0;
}

/**
 * Reads the position of the brick a node points at.
 *
 * @param {unknown} reference Reference node.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {Vector} The position, or the origin when the brick is gone.
 */
export function targetPosition(reference, context) {
  return resolveTarget(reference, context)?.position.clone() ?? new Vector();
}

/**
 * Reads a value that may be a nested expression or a constant.
 *
 * @param {unknown} node Value to read.
 * @param {ExpressionContext} context World the value is read from.
 * @returns {number} The number it evaluates to.
 */
function num(node, context) {
  return evaluateNumber(node, context);
}

/**
 * Reads a value that may be a nested expression or a constant, as text.
 *
 * @param {unknown} node Value to read.
 * @param {ExpressionContext} context World the value is read from.
 * @returns {string} The text it evaluates to.
 */
function text(node, context) {
  const value = evaluate(node, context);

  if (value === undefined) return '';
  return String(value);
}

/**
 * Reads the name of a variable, which may itself be an expression.
 *
 * @param {ReflexiveObject} node Node with a `Variable Name` field.
 * @param {ExpressionContext} context World the value is read from.
 * @returns {string} The variable name.
 */
function variableName(node, context) {
  const name = node['Variable Name'];

  return name !== null && typeof name === 'object' ? text(name, context) : String(name ?? '');
}

/**
 * Converts a positive integer to Roman numerals.
 *
 * @param {number} value Number to convert.
 * @returns {string} The Roman numeral, or the number as text when it cannot be
 *   represented.
 */
function toRoman(value) {
  if (!Number.isFinite(value) || value <= 0) return String(value);

  const whole = Math.floor(value);
  /** @type {Array<[number, string]>} */
  const numerals = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];

  let remaining = whole;
  let result = '';

  for (const [amount, symbol] of numerals) {
    while (remaining >= amount) {
      result += symbol;
      remaining -= amount;
    }
  }

  return result;
}

/**
 * Draws a random number from the round generator, when it has one.
 *
 * The round seeds a deterministic generator so a replay produces the same
 * result. A caller that evaluates an expression outside a full round still
 * gets a valid random number from `Math.random()`.
 *
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {number} A number in `[0, 1)`.
 */
function random(context) {
  const generator = context.level?.random;

  return typeof generator?.next === 'function' ? generator.next() : Math.random();
}

/**
 * Builds a comparison handler.
 *
 * The engine stores the operator in the class name and leaves `Operator`
 * empty, so each comparison gets its own entry.
 *
 * @param {(a: number, b: number) => boolean} compare Comparison to apply.
 * @returns {(node: ReflexiveObject, context: ExpressionContext) => number} Handler.
 */
function comparison(compare) {
  return (node, context) =>
    compare(num(node['Operand A'], context), num(node['Operand B'], context)) ? 1 : 0;
}

/**
 * Builds an arithmetic handler.
 *
 * @param {(a: number, b: number) => number} apply Operator to apply.
 * @returns {(node: ReflexiveObject, context: ExpressionContext) => number} Handler.
 */
function arithmetic(apply) {
  return (node, context) => apply(num(node['Operand A'], context), num(node['Operand B'], context));
}

/**
 * Formats a duration the way the scoreboard does (`m:ss`).
 *
 * @param {number} seconds Seconds elapsed.
 * @returns {string} The formatted duration.
 */
export function formatDuration(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);

  return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * A single opcode of the interpreter.
 *
 * Every handler is pure: it reads the node and the world, and returns a value.
 * Handlers never throw for missing data — a field the editor did not write is
 * read as `0` or `''`, because a level must keep loading.
 *
 * @callback ExpressionHandler
 * @param {ReflexiveObject} node Node being evaluated, already known to be an object.
 * @param {ExpressionContext} context World the expression is read from.
 * @returns {ExpressionValue} The value of the node.
 */

/**
 * The opcodes of the interpreter, keyed by the class the file declares.
 *
 * @type {Record<string, ExpressionHandler>}
 */
const HANDLERS = {
  // --- Arithmetic ---------------------------------------------------------
  /**
   * `Operand A + Operand B`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionAdd: arithmetic((a, b) => a + b),

  /**
   * `Operand A - Operand B`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionSubtract: arithmetic((a, b) => a - b),

  /**
   * `Operand A * Operand B`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionMultiply: arithmetic((a, b) => a * b),

  /**
   * `Operand A / Operand B`, yielding `0` when `Operand B` is `0`.
   *
   * A level is allowed to divide by a variable that happens to be zero; the
   * game keeps running, so the interpreter yields `0` instead of `Infinity`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionDivide: arithmetic((a, b) => (b === 0 ? 0 : a / b)),

  /**
   * `Operand A % Operand B`, yielding `0` when `Operand B` is `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionModulo: arithmetic((a, b) => (b === 0 ? 0 : a % b)),

  // --- Logic --------------------------------------------------------------
  /**
   * `1` when both operands are non-zero, `0` otherwise.
   *
   * @type {ExpressionHandler}
   */
  CExpressionAnd: (node, context) =>
    num(node['Operand A'], context) !== 0 && num(node['Operand B'], context) !== 0 ? 1 : 0,

  /**
   * `1` when at least one operand is non-zero, `0` otherwise.
   *
   * @type {ExpressionHandler}
   */
  CExpressionOr: (node, context) =>
    num(node['Operand A'], context) !== 0 || num(node['Operand B'], context) !== 0 ? 1 : 0,

  /**
   * `1` when `Operand` is zero, `0` otherwise.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNot: (node, context) => (num(node.Operand, context) === 0 ? 1 : 0),

  // --- Comparisons --------------------------------------------------------
  /**
   * `Operand A === Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfEqualTo: comparison((a, b) => a === b),

  /**
   * `Operand A !== Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfNotEqualTo: comparison((a, b) => a !== b),

  /**
   * `Operand A < Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfLessThan: comparison((a, b) => a < b),

  /**
   * `Operand A <= Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfLessThanOrEqualTo: comparison((a, b) => a <= b),

  /**
   * `Operand A > Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfGreaterThan: comparison((a, b) => a > b),

  /**
   * `Operand A >= Operand B`, as `1` or `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfGreaterThanOrEqualTo: comparison((a, b) => a >= b),

  /**
   * `min <= value <= max`, as `1` or `0`.
   *
   * The node reuses `Value` for the left-hand side, so it is not a plain
   * comparison and cannot go through {@link comparison}.
   *
   * Reads `Value`, `Minimum` and `Maximum`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfBetweenInclusive: (node, context) => {
    const value = num(node.Value ?? node['Operand A'], context);
    const minimum = num(node.Minimum ?? node['Operand B'], context);
    const maximum = num(node.Maximum ?? node['Operand B'], context);

    return value >= minimum && value <= maximum ? 1 : 0;
  },

  /**
   * A ternary: `Condition` non-zero picks `If True`, otherwise `If False`.
   *
   * Both branches are read as numbers, so a text branch collapses to `0`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionIfThen: (node, context) => {
    const branch = num(node.Condition, context) !== 0 ? node['If True'] : node['If False'];
    const value = evaluate(branch, context);

    return value === undefined ? num(branch, context) : value;
  },

  // --- Text ---------------------------------------------------------------
  /**
   * A literal shown on the scoreboard. Returns `Text` verbatim.
   *
   * @type {ExpressionHandler}
   */
  CExpressionDisplayableText: (node, context) =>
    node.Text !== null && typeof node.Text === 'object'
      ? text(node.Text, context)
      : String(node.Text ?? ''),

  /**
   * A literal used inside a script. Returns `Text` verbatim.
   *
   * @type {ExpressionHandler}
   */
  CExpressionScriptingText: (node, context) =>
    node.Text !== null && typeof node.Text === 'object'
      ? text(node.Text, context)
      : String(node.Text ?? ''),

  /**
   * Concatenates both operands as text.
   *
   * Both sides are evaluated as expressions first, so nested text nodes and
   * numbers are both rendered before they are joined.
   *
   * @type {ExpressionHandler}
   */
  CExpressionAppendText: (node, context) =>
    `${text(node['Operand A'], context)}${text(node['Operand B'], context)}`,

  /**
   * Code point of the first character of `Text`, or `0` when `Text` is empty.
   *
   * @type {ExpressionHandler}
   */
  CExpressionAsciiValue: (node, context) => text(node.Text, context).charCodeAt(0) || 0,

  /**
   * Number of characters of `Operand`, as a number.
   *
   * @type {ExpressionHandler}
   */
  CExpressionCountTextCharacters: (node, context) => text(node.Operand, context).length,

  /**
   * Substring of `Text`, starting at `Number Of Characters To Skip` and
   * taking `Number Of Characters To Include` characters.
   *
   * @type {ExpressionHandler}
   */
  CExpressionPartOfText: (node, context) => {
    const value = text(node.Text, context);
    const skip = num(node['Number Of Characters To Skip'], context);
    const take = num(node['Number Of Characters To Include'], context);

    return value.slice(skip, skip + take);
  },

  // --- Level state --------------------------------------------------------
  /**
   * Current score of the level.
   *
   * @type {ExpressionHandler}
   */
  CExpressionScore: (_node, context) => context.level.score,

  /**
   * Lives the player has left.
   *
   * @type {ExpressionHandler}
   */
  CExpressionLivesLeft: (_node, context) => context.level.lives,

  /**
   * Rings collected since the level started.
   *
   * @type {ExpressionHandler}
   */
  CExpressionRingsCollectedOnThisLevel: (_node, context) => context.level.rings,

  /**
   * Seconds elapsed since the level started, as a number.
   *
   * @type {ExpressionHandler}
   */
  CExpressionSecondsSinceLevelStarted: (_node, context) => context.level.elapsed,

  /**
   * Seconds elapsed since the level started, as `m:ss`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionFormatedTimeSinceLevelStarted: (_node, context) =>
    formatDuration(context.level.elapsed),

  /**
   * How many bricks the level has created so far.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBricksCreated: (_node, context) => context.level.bricksCreated,

  /**
   * Name of the player, as typed on the title screen.
   *
   * @type {ExpressionHandler}
   */
  CExpressionPlayerName: (_node, context) => context.level.playerName,

  /**
   * Ships the player has left.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfPlayerShips: (_node, context) => context.level.ships,

  /**
   * How many live bricks are named `Brick.Name`. Reads `Brick.Name`.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfBricksWithName: (node, context) => {
    const reference = /** @type {ReflexiveObject | undefined} */ (node.Brick);
    const raw = String(reference?.Name ?? '');
    const normalized = raw.trim().toLowerCase();
    const name =
      normalized === 'this' || normalized === 'thisbrick' ? (context.brick?.name ?? '') : raw;

    return context.level.bricksNamed(name).filter((brick) => !context.level.isDestroyed?.(brick))
      .length;
  },

  /**
   * How many live bricks use the style in `Brick Style`.
   *
   * Hidden and off-screen bricks are only counted when the level asks for
   * them, which is what `Include Invisible Bricks` and
   * `Include Off Screen Bricks` mean.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfBricksOfStyle: (node, context) => {
    const includeHidden = flag(node['Include Invisible Bricks']);
    const includeOffScreen =
      node['Include Off Screen Bricks'] === undefined
        ? true
        : flag(node['Include Off Screen Bricks']);

    return context.level
      .bricksWithStyle(String(node['Brick Style'] ?? ''))
      .filter((brick) => !context.level.isDestroyed?.(brick))
      .filter((brick) => includeHidden || context.level.isHidden?.(brick) !== true)
      .filter((brick) => includeOffScreen || context.level.isOffScreen?.(brick) !== true).length;
  },

  /**
   * `1` when a brick named `Brick.Name` exists, `0` otherwise.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBrickWithNameExists: (node, context) => {
    const brick = resolveTarget(node.Brick, context);

    return brick === undefined || context.level.isDestroyed?.(brick) === true ? 0 : 1;
  },

  /**
   * How many bricks fall inside the box `Position` ± `Range`.
   *
   * `Range` is a two-item array; a missing or malformed range becomes `[0, 0]`,
   * which counts the bricks exactly on `Position`. `Ignore Position Markers`
   * excludes markers and `Count Poisonous Spaceships` includes spaceships when
   * the level asks for them.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBricksNearPosition: (node, context) => {
    const centre = context.level.positionOf(node.Position, context);
    const range = Array.isArray(node.Range) ? node.Range : [0, 0];
    const size = new Vector(Number(range[0]) || 0, Number(range[1]) || 0);
    const ignoreMarkers = Number(node['Ignore Position Markers'] ?? 0) !== 0;
    const countSpaceships = Number(node['Count Poisonous Spaceships'] ?? 0) !== 0;

    return context.level
      .bricksInBox(centre, size)
      .filter((brick) => !context.level.isDestroyed?.(brick))
      .filter((brick) => !(ignoreMarkers && brick.type === 'CBrickPositionMarker'))
      .filter((brick) => countSpaceships || brick.type !== 'CBrickPoisonousSpaceship').length;
  },

  // --- The brick itself ---------------------------------------------------
  /**
   * Name of the brick that owns the expression, or `''` outside a brick.
   *
   * @type {ExpressionHandler}
   */
  CExpressionThisBricksName: (_node, context) => context.brick?.name ?? '',

  /**
   * Current X of the brick named by `Brick`, or `0` when it is gone.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBrickXPosition: (node, context) => brickOf(node, context)?.position.x ?? 0,

  /**
   * Current Y of the brick named by `Brick`, or `0` when it is gone.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBrickYPosition: (node, context) => brickOf(node, context)?.position.y ?? 0,

  /**
   * X the brick named by `Brick` spawned at.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBrickStartingXPosition: (node, context) =>
    brickOf(node, context)?.startPosition.x ?? 0,

  /**
   * Y the brick named by `Brick` spawned at.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBrickStartingYPosition: (node, context) =>
    brickOf(node, context)?.startPosition.y ?? 0,

  // --- Variables ----------------------------------------------------------
  /**
   * Value of `Variable Name` on the owning brick, or `0` when unset.
   *
   * @type {ExpressionHandler}
   */
  CExpressionLocalVariable: (node, context) =>
    context.variables?.get(variableName(node, context)) ?? 0,

  /**
   * Value of `Variable Name` on the brick named `Brick.Name`, or `0` when the
   * brick or the variable is gone.
   *
   * @type {ExpressionHandler}
   */
  CExpressionForeignVariable: (node, context) =>
    resolveTarget(node.Brick, context)?.variable(variableName(node, context)) ?? 0,

  // --- Ball ---------------------------------------------------------------
  /**
   * Current angle of the ball, in degrees.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBallAngle: (_node, context) => context.level.ball?.angle ?? 0,

  /**
   * Current speed of the ball, in pixels per second.
   *
   * @type {ExpressionHandler}
   */
  CExpressionBallSpeed: (_node, context) => context.level.ball?.speed ?? 0,

  /**
   * How many balls exist, moving or not.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfBallsInPlay: (_node, context) => context.level.balls,

  /**
   * How many balls are currently moving.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfMovingBallsInPlay: (_node, context) => context.level.movingBalls,

  /**
   * How many times the ball bounced off the ship.
   *
   * @type {ExpressionHandler}
   */
  CExpressionTimesBallBouncedOffShip: (_node, context) => context.level.shipBounces,

  /**
   * How many bricks the level still requires the player to destroy.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumberOfRequiredBricksLeft: (node, context) => {
    if (!Array.isArray(context.level.bricks)) return context.level.requiredBricks ?? 0;

    const includeHidden = flag(node['Include Invisible Bricks']);
    const includeOffScreen =
      node['Include Off Screen Bricks'] === undefined
        ? true
        : flag(node['Include Off Screen Bricks']);

    return context.level.bricks
      .filter((brick) => brick.isRequired)
      .filter((brick) => !context.level.isDestroyed?.(brick))
      .filter((brick) => includeHidden || context.level.isHidden?.(brick) !== true)
      .filter((brick) => includeOffScreen || context.level.isOffScreen?.(brick) !== true).length;
  },

  /**
   * Whether the fire button is currently held.
   *
   * @type {ExpressionHandler}
   */
  CExpressionFireButtonPressed: (_node, context) =>
    Number(
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (context.level))
        .fireButtonPressed ?? 0,
    ) || 0,

  /**
   * Whether the recall button is currently held.
   *
   * @type {ExpressionHandler}
   */
  CExpressionRecallButtonPressed: (_node, context) =>
    Number(
      /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (context.level))
        .recallButtonPressed ?? 0,
    ) || 0,

  // --- Random -------------------------------------------------------------
  /**
   * A random float in `[Minumum (inclusive), Maximum (inclusive))`.
   *
   * The upper bound is exclusive because of the generator; the misspelling of
   * `Minumum` is the key the file format uses.
   *
   * @type {ExpressionHandler}
   */
  CExpressionRandomFloat: (node, context) => {
    const min = num(node['Minumum (inclusive)'], context);
    const max = num(node['Maximum (inclusive)'], context);

    return min + random(context) * (max - min);
  },

  /**
   * A random integer in `[Minumum (inclusive), Maximum (inclusive)]`.
   *
   * The bounds are rounded inwards, and a reversed range (`min > max`) yields
   * `min` instead of throwing.
   *
   * @type {ExpressionHandler}
   */
  CExpressionRandomInteger: (node, context) => {
    const min = Math.ceil(num(node['Minumum (inclusive)'], context));
    const max = Math.floor(num(node['Maximum (inclusive)'], context));

    if (max < min) return min;

    return min + Math.floor(random(context) * (max - min + 1));
  },

  /**
   * Remaps `Input Value` from the input range to the output range.
   *
   * A degenerate input range (`Minumum Input Value === Maximum Input Value`)
   * yields `Minumum Output Value` instead of dividing by zero. The result is
   * clamped to the output range when `Clamp Output` is non-zero.
   *
   * @type {ExpressionHandler}
   */
  CExpressionScale: (node, context) => {
    const value = num(node['Input Value'], context);
    const inMin = num(node['Minumum Input Value'], context);
    const inMax = num(node['Maximum Input Value'], context);
    const outMin = num(node['Minumum Output Value'], context);
    const outMax = num(node['Maximum Output Value'], context);

    if (inMax === inMin) return outMin;

    const scaled = outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);

    if (Number(node['Clamp Output'] ?? 0) === 0) return scaled;

    return Math.min(Math.max(scaled, Math.min(outMin, outMax)), Math.max(outMin, outMax));
  },

  // --- Constants and conversion -------------------------------------------
  /**
   * A numeric constant.
   *
   * @type {ExpressionHandler}
   */
  CExpressionNumber: (node, context) => num(node.Value, context),

  /**
   * Converts `Value to Convert` to Roman numerals.
   *
   * @type {ExpressionHandler}
   */
  CExpressionAsRomanNumerals: (node, context) => toRoman(num(node['Value to Convert'], context)),

  /**
   * Distance in pixels between two script positions.
   *
   * @type {ExpressionHandler}
   */
  CExpressionDistanceBetweenPoints: (node, context) => {
    const from = context.level.positionOf(node['Point 1'], context);
    const to = context.level.positionOf(node['Point 2'], context);

    return from.distanceTo(to);
  },

  /**
   * Whether the player is currently recalling the ball.
   *
   * @type {ExpressionHandler}
   */
  CExpressionPlayerIsRecalling: (_node, context) => {
    const level = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (context.level));

    return Number(level.playerIsRecalling ?? level.recalling ?? 0) || 0;
  },

  /**
   * Number of times the ball bounced off the ship.
   *
   * @type {ExpressionHandler}
   */
  CExpressionTimmedBallBouncedOffShip: (_node, context) => context.level.shipBounces,
};
