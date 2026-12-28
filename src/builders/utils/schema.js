/**
 * Runtime mirror of `src/types/`.
 *
 * `src/types/*.d.ts` describes the shape of every document the game ships, and
 * `tsc` enforces it on the JSON the builders write. That check has one blind
 * spot it cannot close: `resolveJsonModule` widens every JSON string literal to
 * `string`, so a union such as `__class__?: 'CBrickNormal' | 'CBrickCoin'`
 * collapses to `string` and stops discriminating. A typo in a class name, an
 * `Item Count` that disagrees with its list and a three-element `Tint` all
 * type-check.
 *
 * This module closes that gap. It is the **only** place that knows the
 * vocabulary of the format at runtime, and every document that enters or leaves
 * the project goes through {@link assertDocument}:
 *
 * ```js
 * import { assertDocument } from '#builders/utils/schema.js';
 *
 * assertDocument('levelPack', tree, { label: 'Choices.RicochetI' });
 * ```
 *
 * Keep the tables below in sync with the interfaces of the same name in
 * `src/types/`; `test/schema.mjs` fails when a class of the retail data is
 * missing from a table.
 *
 * @module utils/schema
 */

/**
 * One thing that is wrong with a document.
 *
 * @typedef {object} SchemaIssue
 * @property {'error' | 'warning'} severity How bad the issue is.
 * @property {string} code Machine readable identifier.
 * @property {string} path Location of the value, e.g. `Round List.Round[3].Bricks`.
 * @property {string} message Human readable explanation.
 */

/**
 * How to read one document kind.
 *
 * @typedef {object} DocumentKind
 * @property {string} description One line, used by the CLI and the tests.
 * @property {readonly string[]} roots Classes the root object may declare.
 * @property {boolean} [allowMany] `true` when the file may hold several roots.
 */

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

/**
 * Classes a brick may declare.
 *
 * A brick is anything that carries a `Brick Position`; see
 * `BrickBase` in `src/types/level-brick.d.ts`.
 *
 * @type {readonly string[]}
 */
export const BRICK_CLASSES = Object.freeze([
  'CBrickBallDeflector',
  'CBrickBallFactory',
  'CBrickChangeArea',
  'CBrickCoin',
  'CBrickConcussion',
  'CBrickExploder',
  'CBrickFactory',
  'CBrickFactoryShutdown',
  'CBrickFloatingBall',
  'CBrickGun',
  'CBrickInstantPowerUp',
  'CBrickLayout',
  'CBrickLottery',
  'CBrickMagnetic',
  'CBrickNHitSide',
  'CBrickNearlyIndestructible',
  'CBrickNormal',
  'CBrickNudge',
  'CBrickOnOff',
  'CBrickOptional',
  'CBrickPathPolygon',
  'CBrickPoisonousSpaceship',
  'CBrickPositionMarker',
  'CBrickPowerup',
  'CBrickRail',
  'CBrickShredder',
  'CBrickSlayer',
  'CBrickSpeedChange',
  'CBrickSplitN',
  'CBrickStarfishGoal',
  'CBrickSwitch',
  'CBrickTeleporter',
  'CBrickTrappedBall',
]);

/**
 * Classes a `.BrickStyleSheet` document may declare as its root.
 *
 * The editor stores one class per brick kind, so the list mirrors the
 * `CBrickStyleSheet*` classes.
 *
 * @type {readonly string[]}
 */
export const BRICK_STYLE_CLASSES = Object.freeze([
  'CBrickStyleSheet',
  'CBrickStyleSheetBallDeflector',
  'CBrickStyleSheetBallFactory',
  'CBrickStyleSheetBasicDestructible',
  'CBrickStyleSheetChangeArea',
  'CBrickStyleSheetCoin',
  'CBrickStyleSheetConcussion',
  'CBrickStyleSheetExploder',
  'CBrickStyleSheetFactory',
  'CBrickStyleSheetFactoryShutdown',
  'CBrickStyleSheetFloatingBall',
  'CBrickStyleSheetGun',
  'CBrickStyleSheetInstantPowerUp',
  'CBrickStyleSheetLottery',
  'CBrickStyleSheetMagnetic',
  'CBrickStyleSheetNearlyIndestructible',
  'CBrickStyleSheetNHitSide',
  'CBrickStyleSheetNormal',
  'CBrickStyleSheetNudge',
  'CBrickStyleSheetOnOff',
  'CBrickStyleSheetOptional',
  'CBrickStyleSheetPathPolygon',
  'CBrickStyleSheetPlugIn',
  'CBrickStyleSheetPoisonousSpaceship',
  'CBrickStyleSheetPositionMarker',
  'CBrickStyleSheetPowerup',
  'CBrickStyleSheetRail',
  'CBrickStyleSheetShredder',
  'CBrickStyleSheetSlayer',
  'CBrickStyleSheetSpeedChange',
  'CBrickStyleSheetSplitN',
  'CBrickStyleSheetStarfishGoal',
  'CBrickStyleSheetSwitch',
  'CBrickStyleSheetTeleporter',
  'CBrickStyleSheetTrappedBall',
]);

/**
 * Classes a node of the `PlugIns` behaviour tree may declare.
 *
 * See `src/types/level-plugin.d.ts`.
 *
 * @type {readonly string[]}
 */
export const PLUGIN_CLASSES = Object.freeze([
  'CBrickPlugAcid',
  'CBrickPlugInBlendPositions',
  'CBrickPlugInChangeBrick',
  'CBrickPlugInChangeNeighborsWhenDestroyed',
  'CBrickPlugInChangeSelfAfterDelay',
  'CBrickPlugInCreateBricks',
  'CBrickPlugInDeleteSelf',
  'CBrickPlugInDestroyBricksNearPoint',
  'CBrickPlugInDestroySelf',
  'CBrickPlugInDestroySelfIfOffScreen',
  'CBrickPlugInDisplayValue',
  'CBrickPlugInDropPowerup',
  'CBrickPlugInExpressionTester',
  'CBrickPlugInFastForward',
  'CBrickPlugInFireProjectile',
  'CBrickPlugInGun',
  'CBrickPlugInHide',
  'CBrickPlugInHideAndRevealAfterDelay',
  'CBrickPlugInIf',
  'CBrickPlugInMimicMovement',
  'CBrickPlugInMoveAlongPath',
  'CBrickPlugInMoveAwayFromPointAtConstantSpeed',
  'CBrickPlugInMoveBetweenPoints',
  'CBrickPlugInMoveInDirection',
  'CBrickPlugInMoveToPoint',
  'CBrickPlugInMoveToPointAtConstantSpeed',
  'CBrickPlugInOrbit',
  'CBrickPlugInParticleSystem',
  'CBrickPlugInPoisoned',
  'CBrickPlugInRandomOrderSequence',
  'CBrickPlugInReveal',
  'CBrickPlugInSequence',
  'CBrickPlugInSimultaneous',
  'CBrickPlugInSpawnFloatingText',
  'CBrickPlugInSpeedUp',
  'CBrickPlugInSpring',
  'CBrickPlugInStarFish',
  'CBrickPlugInStateMachine',
  'CBrickPlugInTriggerActionEveryXSeconds',
  'CBrickPlugInTriggerActionWhenDestroyed',
  'CBrickPlugInTriggerActionWhenHit',
  'CBrickPlugInWaitForBrickToBeDestroyed',
  'CBrickPlugInWaitForExpression',
  'CBrickPlugInWaitForMessage',
  'CBrickPlugInWaitForMultipleHits',
  'CBrickPlugInWaitXSeconds',
]);

/**
 * Classes a scripting expression may declare.
 *
 * See `ScriptExpression` in `src/types/level-script.d.ts`.
 *
 * @type {readonly string[]}
 */
export const EXPRESSION_CLASSES = Object.freeze([
  'CExpressionAdd',
  'CExpressionAnd',
  'CExpressionAppendText',
  'CExpressionAsRomanNumerals',
  'CExpressionAsciiValue',
  'CExpressionBallAngle',
  'CExpressionBallSpeed',
  'CExpressionBrickStartingXPosition',
  'CExpressionBrickStartingYPosition',
  'CExpressionBrickWithNameExists',
  'CExpressionBrickXPosition',
  'CExpressionBrickYPosition',
  'CExpressionBricksCreated',
  'CExpressionBricksNearPosition',
  'CExpressionCountTextCharacters',
  'CExpressionDisplayableText',
  'CExpressionDistanceBetweenPoints',
  'CExpressionDivide',
  'CExpressionFireButtonPressed',
  'CExpressionForeignVariable',
  'CExpressionFormatedTimeSinceLevelStarted',
  'CExpressionIfBetweenInclusive',
  'CExpressionIfEqualTo',
  'CExpressionIfGreaterThan',
  'CExpressionIfGreaterThanOrEqualTo',
  'CExpressionIfLessThan',
  'CExpressionIfLessThanOrEqualTo',
  'CExpressionIfNotEqualTo',
  'CExpressionIfThen',
  'CExpressionLivesLeft',
  'CExpressionLocalVariable',
  'CExpressionModulo',
  'CExpressionMultiply',
  'CExpressionNot',
  'CExpressionNumber',
  'CExpressionNumberOfBallsInPlay',
  'CExpressionNumberOfBricksOfStyle',
  'CExpressionNumberOfBricksWithName',
  'CExpressionNumberOfMovingBallsInPlay',
  'CExpressionNumberOfPlayerShips',
  'CExpressionNumberOfRequiredBricksLeft',
  'CExpressionOr',
  'CExpressionPartOfText',
  'CExpressionPlayerIsRecalling',
  'CExpressionPlayerName',
  'CExpressionRandomFloat',
  'CExpressionRandomInteger',
  'CExpressionRecallButtonPressed',
  'CExpressionRingsCollectedOnThisLevel',
  'CExpressionScale',
  'CExpressionScore',
  'CExpressionScriptingText',
  'CExpressionSecondsSinceLevelStarted',
  'CExpressionSubtract',
  'CExpressionThisBricksName',
  'CExpressionTimesBallBouncedOffShip',
  'CExpressionTimmedBallBouncedOffShip',
]);

/**
 * Classes a scripting action may declare.
 *
 * See `ScriptAction` in `src/types/level-script.d.ts`.
 *
 * @type {readonly string[]}
 */
export const ACTION_CLASSES = Object.freeze([
  'CActionBroadcastMessage',
  'CActionDisplayTutialPage',
  'CActionPlayMascotAnimationForAchieveLevelSpecificGoal',
  'CActionPlaySound',
  'CActionRandomAction',
  'CActionSendMessage',
  'CActionSequence',
  'CActionShuffledSequence',
  'CActionSimultaneousActions',
]);

/**
 * Classes that are neither a brick, a plug-in, an expression nor an action.
 *
 * Everything here is a small value object: a position, a strategy, a frame
 * selector or a decoration.
 *
 * @type {readonly string[]}
 */
export const SUPPORT_CLASSES = Object.freeze([
  'CAdvanceToNextItemInSequence',
  'CCanvasInstanceData',
  'CCanvasStyleSheet',
  'CCurrentScale',
  'CDecal',
  'CDecorationGroup',
  'CDecorationSet',
  'CDecorationShape',
  'CEscalatingScale',
  'CFaceAngleAbsoluteAngle',
  'CFaceAngleCurrentAngle',
  'CFaceAngleTowardsPosition',
  'CFaceAngleTowardsTarget',
  'CFrameFrameSelector',
  'CFrameSelectorFromSequence',
  'CLegsPerSecondsMoveBetweenPointsSpeed',
  'CLocalVariable',
  'CLocalVariables',
  'CLoopFrameSelector',
  'CLotteryList',
  'CLotteryLists',
  'CMusicPickerChooseMusic',
  'CMusicPickerDefault',
  'CMusicPickerNoMusic',
  'CNonAnimatedFrameSelector',
  'CParticleType',
  'CPingPongFrameSelector',
  'CPixelsPerSecondMoveBetweenPointsSpeed',
  'CPixelsPerSecondOrbitSpeed',
  'CPlayLogStats',
  'CPrintPlugInDrawDots',
  'CPrintPlugInNone',
  'CPrintPlugInPrintFont',
  'CProjectileAngleAbsoluteAngle',
  'CProjectileAngleCurrentAngle',
  'CProjectileAngleTowardsTarget',
  'CRotationPerSecondsOrbitSpeed',
  'CScaleTypeBasedOnDistance',
  'CScaleTypeProportionate',
  'CScaleTypeStretched',
  'CScriptPositionAbsolutePoint',
  'CScriptPositionBall',
  'CScriptPositionCalculatedPoint',
  'CScriptPositionNamedObject',
  'CScriptPositionPlayerShip',
  'CScriptPositionPointRelativeToBrickStartingPosition',
  'CScriptPositionThisBrick',
  'CScriptReferenceToTarget',
  'CSecondsPerLegMoveBetweenPointsSpeed',
  'CSecondsPerRotationOrbitSpeed',
  'CSetForeignVariable',
  'CSetForeignVariableAction',
  'CSetLocalVariable',
  'CState',
  'CStillFrameSelector',
  'CSyncWithBrickFrameSelector',
]);

/** The class the serializer writes for a list. */
export const ARRAY_CLASS = 'Array';

/**
 * Every class a level document may declare, at any depth.
 *
 * @type {ReadonlySet<string>}
 */
export const LEVEL_CLASSES = new Set([
  ...BRICK_CLASSES,
  ...BRICK_STYLE_CLASSES,
  ...PLUGIN_CLASSES,
  ...EXPRESSION_CLASSES,
  ...ACTION_CLASSES,
  ...SUPPORT_CLASSES,
  ARRAY_CLASS,
  'CBrickLayout',
  'CRoundSetUserMade',
]);

// ---------------------------------------------------------------------------
// Keys the format reserves for itself
// ---------------------------------------------------------------------------

/**
 * Keys that hold a fixed-arity list of numbers.
 *
 * The parser turns `1, 2, 3` into a `number[]`, so a tuple of the wrong length
 * is a real corruption that `tsc` cannot see (`number[]` is not a tuple).
 *
 * @type {Readonly<Record<string, number>>}
 */
const TUPLES = Object.freeze({
  'Brick Position': 2,
  'Blank Background Color': 3,
  'Canvas Color': 3,
  'Capture Center': 2,
  Tint: 3,
  Position: 2,
  Offset: 2,
  Rotation: 0,
  'Texture Offset': 2,
  'Fill Color': 4,
  'Outline Color': 4,
  'Broadcast Center': 0,
});

/**
 * Keys whose value is a list of `[x, y]` pairs.
 *
 * @type {ReadonlySet<string>}
 */
const TUPLE_LISTS = new Set(['m_Polygon', 'Points List']);

/**
 * Fields every brick must carry, whatever its class is.
 *
 * @type {readonly string[]}
 */
const REQUIRED_BRICK_KEYS = Object.freeze(['Brick Position', 'Style Sheet']);

// ---------------------------------------------------------------------------
// Document kinds
// ---------------------------------------------------------------------------

/**
 * Every kind of document the project reads or writes.
 *
 * The key is what {@link assertDocument} takes; `roots` is the set of classes
 * the root object may declare.
 *
 * @type {Readonly<Record<string, DocumentKind>>}
 */
export const DOCUMENT_KINDS = Object.freeze({
  /** A `.RicochetI` / `.RicochetLW` level pack. */
  levelPack: {
    description: 'A level pack (CRoundSetUserMade).',
    roots: ['CRoundSetUserMade'],
  },
  /** A bare `.Ricochet` round. */
  levelRound: {
    description: 'A single round (CBrickLayout).',
    roots: ['CBrickLayout'],
  },
  /** A `.BrickStyleSheet` entry from the level editor palette. */
  brickStyle: {
    description: 'A brick style sheet (CBrickStyleSheet*).',
    roots: BRICK_STYLE_CLASSES,
  },
  /** A `.Quest.txt` campaign index. */
  quest: {
    description: 'A campaign index (CQuest).',
    roots: ['CQuest'],
  },
  /** A `.Tutorial.txt` page. */
  tutorial: {
    description: 'A tutorial page (CTutorial).',
    roots: ['CTutorial'],
  },
  /** The `Stats.dat` player profile. */
  stats: {
    description: 'The player profile (CStats).',
    roots: ['CStats'],
  },
  /** The `Levelsets.dat` level set cache. */
  levelsets: {
    description: 'The level set cache (CRoundSetInfoCache).',
    roots: ['CRoundSetInfoCache'],
  },
  /** A `vssver2.scc` source-control index. */
  scc: {
    description: 'A source-control index.',
    roots: [],
  },
  /**
   * A document described by `ReflexiveObject` in `src/types/`.
   *
   * The catch-all builders (`.BrickStyleSheet`, `.Background`, `.PowerUp`,
   * `.PlayerShipStyleSheet`, `.foo`, `.PGen`, ...) keep the raw tree, so the
   * only thing the schema promises is "a parsed object".
   */
  reflexive: {
    description: 'An unmodelled Reflexive document (ReflexiveObject).',
    roots: [],
  },
});

/**
 * Picks the kind of a level file from its root class.
 *
 * @param {unknown} value Parsed document.
 * @returns {'levelPack' | 'levelRound' | 'quest' | 'tutorial' | 'unknown'} The kind.
 */
export function levelKindOf(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return 'unknown';

  const root = /** @type {{ __class__?: unknown }} */ (value).__class__;

  if (root === 'CRoundSetUserMade') return 'levelPack';
  if (root === 'CBrickLayout') return 'levelRound';
  if (root === 'CQuest') return 'quest';
  if (root === 'CTutorial') return 'tutorial';

  return 'unknown';
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Thrown by {@link assertDocument} when a document does not match its schema.
 */
export class SchemaError extends Error {
  /**
   * @param {string} kind Kind that failed.
   * @param {string} label Document name, used in the message.
   * @param {SchemaIssue[]} issues Everything that is wrong with the document.
   */
  constructor(kind, label, issues) {
    const shown = issues.slice(0, 10);
    const lines = shown.map((issue) => `  ${issue.path}: ${issue.message}`);
    const more =
      issues.length > shown.length ? `\n  ... and ${issues.length - shown.length} more` : '';

    super(`${label} is not a valid ${kind}:\n${lines.join('\n')}${more}`);

    this.name = 'SchemaError';
    /** Kind that failed. */
    this.kind = kind;
    /** Document name, as given to {@link assertDocument}. */
    this.label = label;
    /** Every issue found, in document order. */
    this.issues = issues;
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Appends an issue.
 *
 * @param {SchemaIssue[]} issues List to append to.
 * @param {string} code Machine readable identifier.
 * @param {string} path Location of the value.
 * @param {string} message Human readable explanation.
 * @returns {void}
 */
function fail(issues, code, path, message) {
  issues.push({ severity: 'error', code, path: path === '' ? '<root>' : path, message });
}

/**
 * Reports whether a value is a plain object.
 *
 * @param {unknown} value Value to test.
 * @returns {value is Record<string, unknown>} `true` for a non-null object.
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reports whether a value is the serializer's list wrapper.
 *
 * @param {Record<string, unknown>} node Value to test.
 * @returns {boolean} `true` when `node` is a list.
 */
function isList(node) {
  return node.__class__ === ARRAY_CLASS;
}

/**
 * Reports whether a value is an opaque binary payload.
 *
 * A `Key=<n> bytes of binary in ASCII esc` field is kept verbatim by the
 * parser (see `reflexive.js`), so its `__class__` is the header of the payload,
 * not a class name.
 *
 * @param {Record<string, unknown>} node Value to test.
 * @returns {boolean} `true` when `node` is a binary payload.
 */
function isBinary(node) {
  return Array.isArray(node.__binary__);
}

/**
 * Validates one object of the tree.
 *
 * @param {Record<string, unknown>} node Object to validate.
 * @param {string} path Location of `node`.
 * @param {SchemaIssue[]} issues Receives every problem found.
 * @returns {void}
 */
function visitObject(node, path, issues) {
  // An opaque payload is a leaf: its `__class__` is the `N bytes of binary`
  // header, not a class name, and nothing below it is a document node.
  if (isBinary(node)) return;

  const className = node.__class__;

  // A handful of blocks (`Dynamic Properties`) store a version number in
  // `__class__` instead of a class name, and a binary payload stores its
  // `N bytes of binary` header there. Only a C++-looking name is a class.
  if (typeof className === 'string' && /^[A-Z]/.test(className) && !LEVEL_CLASSES.has(className)) {
    fail(issues, 'unknown-class', path, `unknown class "${className}"`);
  }

  /**
   * Builds the path of a child.
   *
   * @param {string} key Child key.
   * @returns {string} Path of the child.
   */
  const at = (key) => (path === '' ? key : `${path}.${key}`);

  if (isList(node)) visitList(node, path, issues);

  for (const [key, child] of Object.entries(node)) {
    if (key === '__class__') continue;

    checkTuple(key, child, at(key), issues);

    if (Array.isArray(child)) {
      child.forEach((item, index) => {
        if (isObject(item)) visitObject(item, `${at(key)}[${index}]`, issues);
      });
      continue;
    }

    if (isObject(child)) visitObject(child, at(key), issues);
  }

  if (node['Brick Position'] !== undefined) checkBrick(node, path, issues);
}

/**
 * Validates the count of a list and walks its items.
 *
 * Most lists use `Item Count` plus a key named after the item type, but the
 * legacy array form (`Break Particle Types` in `.BrickStyleSheet`) uses
 * `Array Count` and `Array Item` instead.
 *
 * @param {Record<string, unknown>} node List to validate.
 * @param {string} path Location of `node`.
 * @param {SchemaIssue[]} issues Receives every problem found.
 * @returns {void}
 */
function visitList(node, path, issues) {
  const legacy = Object.hasOwn(node, 'Array Count') || Object.hasOwn(node, 'Array Item');
  const countKey = legacy ? 'Array Count' : 'Item Count';
  const keys = Object.keys(node).filter(
    (key) => key !== '__class__' && key !== 'Item Count' && key !== 'Array Count',
  );
  const count = node[countKey];

  // `{ __class__: "Array" }` is how the game writes an empty list, so no item
  // key at all is valid; two of them would be ambiguous.
  if (keys.length === 0) {
    if (count !== undefined && Number(count) !== 0) {
      fail(
        issues,
        'invalid-count',
        path,
        `"${countKey}" is ${String(count)} but the list is empty`,
      );
    }
    return;
  }

  if (keys.length > 1) {
    fail(issues, 'invalid-list', path, `a list holds one item key, found ${keys.join(', ')}`);
    return;
  }

  const items = node[keys[0]];
  const isArray = Array.isArray(items);

  if (count === undefined) {
    if (isArray) {
      fail(issues, 'invalid-count', path, `"${keys[0]}" is an array but has no "${countKey}"`);
    }
    return;
  }

  if (!isArray) {
    if (Number(count) !== 1) {
      fail(issues, 'invalid-count', path, `"${countKey}" is ${String(count)} but the list has 1`);
    }
    return;
  }

  if (Number(count) !== items.length) {
    fail(
      issues,
      'invalid-count',
      path,
      `"${countKey}" is ${String(count)} but the list has ${items.length}`,
    );
  }
}

/**
 * Validates a brick, whatever its class is.
 *
 * @param {Record<string, unknown>} node Brick to validate.
 * @param {string} path Location of `node`.
 * @param {SchemaIssue[]} issues Receives every problem found.
 * @returns {void}
 */
function checkBrick(node, path, issues) {
  for (const key of REQUIRED_BRICK_KEYS) {
    if (node[key] === undefined) fail(issues, 'missing-key', path, `missing "${key}"`);
  }
}

/**
 * Validates a fixed-arity numeric field.
 *
 * @param {string} key Key that holds the value.
 * @param {unknown} child Value to validate.
 * @param {string} path Location of the value.
 * @param {SchemaIssue[]} issues Receives every problem found.
 * @returns {void}
 */
function checkTuple(key, child, path, issues) {
  if (TUPLE_LISTS.has(key) && Array.isArray(child)) {
    if (child.length === 0 || child.length % 2 !== 0) {
      fail(
        issues,
        'invalid-tuple',
        path,
        `expected pairs of numbers, got ${child.length} value(s)`,
      );
      return;
    }
  }

  const arity = TUPLES[key];

  if (arity === undefined || arity === 0 || !Array.isArray(child)) return;

  if (child.length !== arity) {
    fail(issues, 'invalid-tuple', path, `expected ${arity} numbers, got ${child.length}`);
    return;
  }

  if (!child.every((item) => typeof item === 'number' && Number.isFinite(item))) {
    fail(issues, 'invalid-tuple', path, 'expected numbers, got ' + JSON.stringify(child));
  }
}

/**
 * Validates a parsed document against the schema of `kind`.
 *
 * Only the invariants `tsc` cannot express are checked: the class vocabulary,
 * the `Item Count` of every list, the arity of the fixed-size numeric fields
 * and the fields every brick must carry. Unknown keys are allowed, because the
 * game ignores them and a newer editor build may add more.
 *
 * @param {string} kind One of the {@link DOCUMENT_KINDS} keys.
 * @param {unknown} document Parsed document.
 * @returns {SchemaIssue[]} Everything that is wrong with `document`, empty when it is valid.
 * @throws {TypeError} When `kind` is not a known kind.
 */
export function validateDocument(kind, document) {
  const definition = DOCUMENT_KINDS[kind];

  if (definition === undefined) {
    throw new TypeError(
      `validateDocument: unknown kind "${kind}". Known kinds: ${Object.keys(DOCUMENT_KINDS).join(', ')}.`,
    );
  }

  /** @type {SchemaIssue[]} */
  const issues = [];

  if (!isObject(document)) {
    fail(issues, 'invalid-document', '', 'expected an object');
    return issues;
  }

  const root = /** @type {Record<string, unknown>} */ (document);
  const expected = definition.roots;

  if (expected.length > 0 && !expected.includes(String(root.__class__))) {
    fail(
      issues,
      'invalid-root',
      '',
      `expected ${expected.map((name) => `"${name}"`).join(' or ')}, got "${String(root.__class__)}"`,
    );
  }

  // A level pack without a round is not playable, and the level browser has no
  // way to render it, so an empty `Round List` is treated as corruption.
  if (kind === 'levelPack') checkRoundList(root, issues);
  if (kind === 'levelPack' || kind === 'levelRound' || kind === 'brickStyle') {
    visitObject(root, '', issues);
  }

  return issues;
}

/**
 * Checks that a level pack declares at least one round.
 *
 * @param {Record<string, unknown>} root Parsed pack.
 * @param {SchemaIssue[]} issues Receives every problem found.
 * @returns {void}
 */
function checkRoundList(root, issues) {
  const list = root['Round List'];

  if (list === undefined) {
    fail(issues, 'missing-key', 'Round List', 'a level pack must declare its rounds');
    return;
  }

  if (!isObject(list) || list.Round === undefined) {
    fail(issues, 'missing-key', 'Round List', 'a level pack must declare at least one round');
  }
}

/**
 * Validates a document and throws when it is not.
 *
 * @param {string} kind One of the {@link DOCUMENT_KINDS} keys.
 * @param {unknown} document Parsed document.
 * @param {{ label?: string }} [options] `label` names the document in the error.
 * @returns {void}
 * @throws {SchemaError} When `document` does not match `kind`.
 */
export function assertDocument(kind, document, options = {}) {
  const issues = validateDocument(kind, document);

  if (issues.length === 0) return;

  throw new SchemaError(kind, options.label ?? `<${kind}>`, issues);
}
