/// <reference path="./reflexive.d.ts" />

/**
 * The visual scripting language of a level.
 *
 * Every round is a data-flow program: bricks own a {@link BrickPlugIn} tree,
 * and the leaves of that tree evaluate {@link ScriptExpression}s, move towards
 * {@link ScriptPosition}s and run {@link ScriptAction}s. All three are open
 * unions discriminated by `__class__`, so the shape below is a map of the
 * vocabulary the shipped editor can emit.
 *
 * @module level-script
 */

/**
 * A value the scripting engine can evaluate.
 *
 * A bare number is a constant; anything else is a node of the expression tree.
 */
type ScriptValue = number | ScriptExpression;

/**
 * A reference to a brick by {@link BrickBase.Name}.
 *
 * `"This"` and `"ThisBrick"` are accepted by the engine and mean the brick the
 * plug-in is attached to.
 */
interface ScriptReference {
  __class__?: 'CScriptReferenceToTarget';
  /** Name of the target brick. */
  Name: string | number;
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

/** A point in the level, in board coordinates. */
interface ScriptPositionAbsolutePoint {
  __class__?: 'CScriptPositionAbsolutePoint';
  /** `[x, y]` in board coordinates. */
  Position: [number, number];
}

/** The current position of a ball. */
interface ScriptPositionBall {
  __class__?: 'CScriptPositionBall';
}

/** A point computed from two expressions. */
interface ScriptPositionCalculatedPoint {
  __class__?: 'CScriptPositionCalculatedPoint';
  /** Horizontal coordinate. */
  X: ScriptValue;
  /** Vertical coordinate. */
  Y: ScriptValue;
  /** `1` to add the brick starting position to the result. */
  'Relative To Starting Point'?: number;
}

/** The position of a named brick. */
interface ScriptPositionNamedObject {
  __class__?: 'CScriptPositionNamedObject';
  /** Brick to follow. */
  Position: ScriptReference;
}

/** The current position of the player ship. */
interface ScriptPositionPlayerShip {
  __class__?: 'CScriptPositionPlayerShip';
}

/** A point relative to where the brick was placed in the editor. */
interface ScriptPositionPointRelativeToBrickStartingPosition {
  __class__?: 'CScriptPositionPointRelativeToBrickStartingPosition';
  /** Offset from the starting position. */
  Position: [number, number];
}

/** The current position of the brick itself. */
interface ScriptPositionThisBrick {
  __class__?: 'CScriptPositionThisBrick';
}

/** Any point the scripting engine can resolve. */
type ScriptPosition =
  | ScriptPositionAbsolutePoint
  | ScriptPositionBall
  | ScriptPositionCalculatedPoint
  | ScriptPositionNamedObject
  | ScriptPositionPlayerShip
  | ScriptPositionPointRelativeToBrickStartingPosition
  | ScriptPositionThisBrick;

// ---------------------------------------------------------------------------
// Expressions
// ---------------------------------------------------------------------------

/** A leaf expression that only reads level state. */
interface ScriptExpressionLeaf {
  /** Only the leaves that take no argument are described here. */
  __class__?:
    | 'CExpressionBallAngle'
    | 'CExpressionBallSpeed'
    | 'CExpressionBricksCreated'
    | 'CExpressionFireButtonPressed'
    | 'CExpressionFormatedTimeSinceLevelStarted'
    | 'CExpressionLivesLeft'
    | 'CExpressionNumberOfBallsInPlay'
    | 'CExpressionNumberOfMovingBallsInPlay'
    | 'CExpressionPlayerIsRecalling'
    | 'CExpressionPlayerName'
    | 'CExpressionRecallButtonPressed'
    | 'CExpressionTimmedBallBouncedOffShip'
    | 'CExpressionRingsCollectedOnThisLevel'
    | 'CExpressionScore'
    | 'CExpressionSecondsSinceLevelStarted'
    | 'CExpressionThisBricksName'
    | 'CExpressionTimesBallBouncedOffShip';
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/**
 * An infix operator.
 *
 * The four arithmetic operators, the two boolean ones and `Modulo` share a
 * shape: two operands and an `Operator` field the engine never fills in.
 */
interface ScriptExpressionBinary {
  /** Which operator this node is. */
  __class__?:
    | 'CExpressionAdd'
    | 'CExpressionAnd'
    | 'CExpressionDivide'
    | 'CExpressionModulo'
    | 'CExpressionMultiply'
    | 'CExpressionOr'
    | 'CExpressionSubtract';
  /** Left operand. */
  'Operand A': ScriptValue;
  /** Serialised operator; always empty. */
  Operator?: string;
  /** Right operand. */
  'Operand B': ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** `not A`. */
interface ScriptExpressionNot {
  __class__?: 'CExpressionNot';
  /** Operand. */
  Operand: ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/**
 * A comparison.
 *
 * The engine stores the operator both in `__class__` (one class per operator)
 * and in the unused `Operator` field, which is always empty.
 */
interface ScriptExpressionComparison {
  __class__?:
    | 'CExpressionIfBetweenInclusive'
    | 'CExpressionIfEqualTo'
    | 'CExpressionIfGreaterThan'
    | 'CExpressionIfGreaterThanOrEqualTo'
    | 'CExpressionIfLessThan'
    | 'CExpressionIfLessThanOrEqualTo'
    | 'CExpressionIfNotEqualTo';
  /** Left operand. */
  'Operand A'?: ScriptValue;
  /** Serialised operator; always empty. */
  Operator?: string;
  /** Right operand. */
  'Operand B'?: ScriptValue;
  /** Lower bound, for the `between` operator. */
  Value?: ScriptValue;
  /** Lower bound, for the `between` operator. */
  Minimum?: number;
  /** Upper bound, for the `between` operator. */
  Maximum?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A ternary. */
interface ScriptExpressionIfThen {
  __class__?: 'CExpressionIfThen';
  /** Condition to test. */
  Condition: ScriptExpression;
  /** Value when the condition holds. */
  'If True': ScriptValue;
  /** Value otherwise. */
  'If False': ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A random floating point number. */
interface ScriptExpressionRandomFloat {
  __class__?: 'CExpressionRandomFloat';
  /** Lower bound, inclusive. */
  'Minumum (inclusive)': number;
  /** Upper bound, inclusive. */
  'Maximum (inclusive)': number;
}

/** A random integer. */
interface ScriptExpressionRandomInteger {
  __class__?: 'CExpressionRandomInteger';
  /** Lower bound, inclusive. */
  'Minumum (inclusive)': number;
  /** Upper bound, inclusive. */
  'Maximum (inclusive)': number;
}

/** The number of bricks of a style that are still alive. */
interface ScriptExpressionNumberOfBricksOfStyle {
  __class__?: 'CExpressionNumberOfBricksOfStyle';
  /** Style sheet to count. */
  'Brick Style': string;
  /** `1` to count the bricks that are not visible. */
  'Include Invisible Bricks'?: number;
  /** `1` to count the bricks that are off screen. */
  'Include Off Screen Bricks'?: number;
}

/** The number of bricks that are required to finish the level. */
interface ScriptExpressionNumberOfRequiredBricksLeft {
  __class__?: 'CExpressionNumberOfRequiredBricksLeft';
  /** `1` to count the bricks that are not visible. */
  'Include Invisible Bricks'?: number;
  /** `1` to count the bricks that are off screen. */
  'Include Off Screen Bricks'?: number;
}

/** The number of bricks near a point. */
interface ScriptExpressionBricksNearPosition {
  __class__?: 'CExpressionBricksNearPosition';
  /** Centre of the search area. */
  Position: ScriptPosition;
  /** `[x, y]` radius of the search area. */
  Range: [number, number];
  /** `1` to ignore position markers. */
  'Ignore Position Markers'?: number;
  /** `1` to count poisonous spaceships. */
  'Count Poisonous Spaceships'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** The distance between two points. */
interface ScriptExpressionDistanceBetweenPoints {
  __class__?: 'CExpressionDistanceBetweenPoints';
  /** First point. */
  'Point 1': ScriptPosition;
  /** Second point. */
  'Point 2': ScriptPosition;
}

/** A local variable of the brick. */
interface ScriptExpressionLocalVariable {
  __class__?: 'CExpressionLocalVariable';
  /** Name of the variable. */
  'Variable Name': string | number;
}

/** A variable owned by another brick. */
interface ScriptExpressionForeignVariable {
  __class__?: 'CExpressionForeignVariable';
  /** Brick that owns the variable. */
  Brick: ScriptReference;
  /** Name of the variable, or an expression that produces it. */
  'Variable Name': ScriptValue | ScriptExpression;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A literal string. */
interface ScriptExpressionDisplayableText {
  __class__?: 'CExpressionDisplayableText';
  /** The text. */
  Text: string | number;
}

/** A literal string built from the editor. */
interface ScriptExpressionScriptingText {
  __class__?: 'CExpressionScriptingText';
  /** The text. */
  Text: string | number;
}

/** `A` followed by `B`. */
type ScriptExpressionAppendText = Omit<ScriptExpressionBinary, '__class__'> & {
  __class__?: 'CExpressionAppendText';
};

/** The character code of a one-character string. */
interface ScriptExpressionAsciiValue {
  __class__?: 'CExpressionAsciiValue';
  /** Text to convert. */
  Text: ScriptValue;
}

/** The number of characters of a string. */
interface ScriptExpressionCountTextCharacters {
  __class__?: 'CExpressionCountTextCharacters';
  /** Text to measure. */
  Operand: ScriptValue;
}

/** A substring. */
interface ScriptExpressionPartOfText {
  __class__?: 'CExpressionPartOfText';
  /** Source string. */
  Text: ScriptValue;
  /** Characters to skip. */
  'Number Of Characters To Skip': ScriptValue;
  /** Characters to keep. */
  'Number Of Characters To Include': ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A numeric constant. */
interface ScriptExpressionNumber {
  __class__?: 'CExpressionNumber';
  /** Constant value. */
  Value: ScriptValue;
}

/** Converts a number to Roman numerals. */
interface ScriptExpressionAsRomanNumerals {
  __class__?: 'CExpressionAsRomanNumerals';
  /** Value to convert. */
  'Value to Convert': ScriptValue;
}

/** Remaps a value from one range to another. */
interface ScriptExpressionScale {
  __class__?: 'CExpressionScale';
  /** Value to remap. */
  'Input Value': ScriptValue;
  /** Lower bound of the input range. */
  'Minumum Input Value': number;
  /** Upper bound of the input range. */
  'Maximum Input Value': number;
  /** Lower bound of the output range. */
  'Minumum Output Value': ScriptValue;
  /** Upper bound of the output range. */
  'Maximum Output Value': number;
  /** `1` to clamp the result to the output range. */
  'Clamp Output'?: number;
}

/** The `[x, y]` position of a brick. */
interface ScriptExpressionBrickPosition {
  __class__?:
    | 'CExpressionBrickStartingXPosition'
    | 'CExpressionBrickStartingYPosition'
    | 'CExpressionBrickXPosition'
    | 'CExpressionBrickYPosition'
    | 'CExpressionBrickWithNameExists'
    | 'CExpressionNumberOfBricksWithName';
  /** Brick to read. */
  Brick: ScriptReference;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** The number of player ships, optionally including the destroyed ones. */
interface ScriptExpressionNumberOfPlayerShips {
  __class__?: 'CExpressionNumberOfPlayerShips';
  /** `1` to include the ships that were already destroyed. */
  'Include Destroyed Ships In Count'?: number;
}

/**
 * Any expression the scripting engine can evaluate.
 *
 * The union is intentionally open: a level written by a newer editor build
 * still type-checks, it just falls back to the base shape.
 */
type ScriptExpression =
  | ScriptExpressionAppendText
  | ScriptExpressionAsciiValue
  | ScriptExpressionAsRomanNumerals
  | ScriptExpressionBinary
  | ScriptExpressionBrickPosition
  | ScriptExpressionBricksNearPosition
  | ScriptExpressionComparison
  | ScriptExpressionCountTextCharacters
  | ScriptExpressionDisplayableText
  | ScriptExpressionDistanceBetweenPoints
  | ScriptExpressionForeignVariable
  | ScriptExpressionIfThen
  | ScriptExpressionLeaf
  | ScriptExpressionLocalVariable
  | ScriptExpressionNot
  | ScriptExpressionNumber
  | ScriptExpressionNumberOfBricksOfStyle
  | ScriptExpressionNumberOfPlayerShips
  | ScriptExpressionNumberOfRequiredBricksLeft
  | ScriptExpressionPartOfText
  | ScriptExpressionRandomFloat
  | ScriptExpressionRandomInteger
  | ScriptExpressionScale
  | ScriptExpressionScriptingText;

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Plays a sound. */
interface ScriptActionPlaySound {
  __class__?: 'CActionPlaySound';
  /** Sound name or path below `Resources/Sounds/`. */
  Sound: string;
  /** Volume, `0`-`100`. */
  Volume?: number | ScriptExpression;
  /** Playback rate, `100` being unmodified. */
  Pitch?: number | ScriptExpression;
}

/** Sends a message to one brick. */
interface ScriptActionSendMessage {
  __class__?: 'CActionSendMessage';
  /** Message to send. */
  Message: string | number;
  /** Brick that receives the message. */
  'Brick To Send To': ScriptReference;
}

/** Sends a message to every brick in a radius. */
interface ScriptActionBroadcastMessage {
  __class__?: 'CActionBroadcastMessage';
  /** Message to send. */
  Message: string | number;
  /** Centre of the broadcast. */
  'Broadcast Center': ScriptPosition;
  /** Radius of the broadcast, in pixels. */
  'Broadcast Radius': number;
}

/** Opens a tutorial page. */
interface ScriptActionDisplayTutorialPage {
  __class__?: 'CActionDisplayTutialPage';
  /** Tutorial page to open. */
  Tutorial: string;
}

/** Plays a mascot animation. */
interface ScriptActionPlayMascotAnimation {
  __class__?: 'CActionPlayMascotAnimationForAchieveLevelSpecificGoal';
  /** Animation to play. */
  Animation: string;
}

/** Runs one of its children at random. */
interface ScriptActionRandomAction {
  __class__?: 'CActionRandomAction';
  /** Candidate actions. */
  Action: ReflexiveList<ScriptAction, 'Action'>;
}

/** Runs its children in order. */
interface ScriptActionSequence {
  __class__?: 'CActionSequence';
  /** Actions to run. */
  Action: ReflexiveList<ScriptAction, 'Action'>;
  /** What to do once the sequence is done. */
  'When Done'?: string;
  /** Index of the next action, when the sequence loops. */
  'Next Action Index'?: number;
}

/** Runs its children in a shuffled order. */
interface ScriptActionShuffledSequence {
  __class__?: 'CActionShuffledSequence';
  /** Actions to run. */
  Action: ReflexiveList<ScriptAction, 'Action'>;
  /** What to do once the sequence is done. */
  'When Done'?: string;
  /** Index of the next action, when the sequence loops. */
  'Next Action Index'?: number;
}

/** Runs all of its children at once. */
interface ScriptActionSimultaneousActions {
  __class__?: 'CActionSimultaneousActions';
  /** Actions to run. */
  Action: ReflexiveList<ScriptAction, 'Action'>;
}

/** Writes a local variable. */
interface ScriptActionSetLocalVariable {
  __class__?: 'CSetLocalVariable';
  /** Name of the variable. */
  'Variable Name': string | number;
  /** New value. */
  Value: ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Writes a variable owned by another brick. */
interface ScriptActionSetForeignVariable {
  __class__?: 'CSetForeignVariableAction' | 'CSetForeignVariable';
  /** Brick that owns the variable. */
  Brick: ScriptReference;
  /** Name of the variable. */
  'Variable Name': string | ScriptValue;
  /** New value. */
  Value: ScriptValue;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Advances the sequence of another brick. */
interface ScriptActionAdvanceToNextItemInSequence {
  __class__?: 'CAdvanceToNextItemInSequence';
  /** Brick that owns the sequence. */
  'Brick With Sequence': ScriptReference;
}

/** Any action the scripting engine can run. */
type ScriptAction =
  | ScriptActionAdvanceToNextItemInSequence
  | ScriptActionBroadcastMessage
  | ScriptActionDisplayTutorialPage
  | ScriptActionPlayMascotAnimation
  | ScriptActionPlaySound
  | ScriptActionRandomAction
  | ScriptActionSendMessage
  | ScriptActionSequence
  | ScriptActionSetForeignVariable
  | ScriptActionSetLocalVariable
  | ScriptActionShuffledSequence
  | ScriptActionSimultaneousActions;

// ---------------------------------------------------------------------------
// Strategies
// ---------------------------------------------------------------------------

/** Picks the music of a round. */
type MusicPicker =
  | { __class__?: 'CMusicPickerNoMusic' }
  | { __class__?: 'CMusicPickerDefault' }
  | { __class__?: 'CMusicPickerChooseMusic'; 'Music To Play': string };

/** Picks the frame a brick renders. */
type FrameSelector =
  | { __class__?: 'CFrameFrameSelector'; Frame: string }
  | { __class__?: 'CFrameSelectorFromSequence'; Image: string }
  | { __class__?: 'CNonAnimatedFrameSelector'; Image?: string }
  | { __class__?: 'CStillFrameSelector'; Image: string; Frame: number }
  | { __class__?: 'CLoopFrameSelector'; Image: string; Speed: number; 'Start Frame': number }
  | {
      __class__?: 'CPingPongFrameSelector';
      Image: string;
      Speed: number;
      'Start Frame': number;
      'Ease InOut'?: number;
    }
  | { __class__?: 'CSyncWithBrickFrameSelector'; Image: string };

/** How long an orbit takes. */
type OrbitSpeed =
  | { __class__?: 'CSecondsPerRotationOrbitSpeed'; Speed: number }
  | { __class__?: 'CPixelsPerSecondOrbitSpeed'; speed: number }
  | { __class__?: 'CRotationPerSecondsOrbitSpeed'; Speed: number };

/** How long a leg of a two-point move takes. */
type MoveBetweenPointsSpeed =
  | { __class__?: 'CSecondsPerLegMoveBetweenPointsSpeed'; Speed: number }
  | { __class__?: 'CPixelsPerSecondMoveBetweenPointsSpeed'; speed: number }
  | { __class__?: 'CLegsPerSecondsMoveBetweenPointsSpeed'; Speed: number };

/** The direction a projectile is fired at. */
type ProjectileAngle =
  | { __class__?: 'CProjectileAngleAbsoluteAngle'; Angle: number }
  | { __class__?: 'CProjectileAngleCurrentAngle' }
  | { __class__?: 'CProjectileAngleTowardsTarget'; Target: ScriptReference };

/** The direction a brick faces. */
type FaceAngle =
  | { __class__?: 'CFaceAngleAbsoluteAngle'; Angle: number }
  | { __class__?: 'CFaceAngleCurrentAngle' }
  | { __class__?: 'CFaceAngleTowardsPosition'; Position: [number, number] }
  | { __class__?: 'CFaceAngleTowardsTarget'; Target: ScriptReference };

/** How a spawned brick is scaled. */
type ScaleType =
  | { __class__?: 'CCurrentScale' }
  | { __class__?: 'CScaleTypeProportionate'; by: number }
  | { __class__?: 'CScaleTypeStretched'; 'Horizontal by': number; 'Vertical by': number }
  | {
      __class__?: 'CScaleTypeBasedOnDistance';
      'Reference Point': ScriptPosition;
      Minimum: number;
      Maximum: number;
    }
  | { __class__?: 'CEscalatingScale'; 'First Scale': number; 'Last Scale': number };

/** A variable declared by a level. */
interface LocalVariable {
  __class__?: 'CLocalVariable';
  /** Name used by {@link ScriptExpressionLocalVariable}. */
  Name: string | number;
  /** Initial value. */
  Value: number | string;
  /** Type of {@link Value}; `Float` in every shipped level. */
  Type: string;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** The variables declared by a level. */
interface LocalVariables {
  __class__?: 'CLocalVariables';
  /** Declared variables. */
  'Variable List'?: ReflexiveList<LocalVariable, 'Variable'>;
}

// ---------------------------------------------------------------------------
// Closed vocabularies
// ---------------------------------------------------------------------------
//
// The editor only offers a fixed list of choices for these fields, and the
// serialiser writes the label verbatim. The values below are the ones the
// retail data actually contains; `(string & {})` keeps a level written by a
// newer editor build assignable instead of failing the build over a label
// nobody has seen yet.

/** How a brick picks its starting point in a two-point move. */
type ScriptStartType =
  'Start From Point 1' | 'Stay In Sync With Other Bricks On Same Line' | (string & {});

/** How a brick walks its path. */
type ScriptLoopType = 'Loop Backwards' | 'Forth And Back' | 'Back And Forth' | (string & {});

/** Whether a brick walks its path at a constant speed. */
type ScriptPathSpeedType = 'Constant Speed' | 'Variable Speed' | (string & {});

/** Whether a spawned brick lands in front of or behind the current layer. */
type ScriptZOrder = 'Create In Back' | 'Create In Front' | (string & {});

/** Horizontal alignment of a printed value. */
type ScriptJustification = 'Justify Center' | 'Justify Left' | 'Justify Right' | (string & {});

/** Direction of an orbit. The typo is in the file format. */
type ScriptDirection = 'Clockwise' | 'Counterclockwise' | (string & {});

/** What a sequence does once its last step is done. */
type ScriptSequenceEnd = 'Stop' | 'Repeat Sequence' | (string & {});

/** What a starfish plug-in draws. */
type ScriptStarfishType =
  | 'String'
  | 'No Starfish - Just Play An Effect'
  | 'Automatic'
  | 'Float'
  | 'Actual Starfish'
  | 'Integer'
  | (string & {});
