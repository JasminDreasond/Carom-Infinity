/// <reference path="./reflexive.d.ts" />
/// <reference path="./level-script.d.ts" />

/**
 * The behaviour tree of a brick.
 *
 * `PlugIns` is the scripting language of a level. Every node is an object whose
 * `__class__` names a `CBrickPlugIn*` class, and the interesting nodes
 * (`Sequence`, `Simultaneous`, `If`, `StateMachine`) own children, so the whole
 * tree is serialised inline.
 *
 * All the fields are optional: the engine only writes what differs from the
 * default, so the same class shows up with wildly different key sets.
 *
 * @module level-plugin
 */

/** Gives the brick an acid effect. */
interface BrickPlugAcid {
  __class__?: 'CBrickPlugAcid';
}

/** Attaches a particle system to the brick. */
interface BrickPlugInParticleSystem {
  __class__?: 'CBrickPlugInParticleSystem';
  /** Particle system to spawn, relative to `Resources/`. */
  'Particle System'?: string;
  /** Offset from the owner, in pixels. */
  'Offset From Owner'?: number;
}

/** Speeds the ball up when it hits the brick. */
interface BrickPlugInSpeedUp {
  __class__?: 'CBrickPlugInSpeedUp';
  /** Sequence played while the speed-up is active. */
  'Speed Up Sequence'?: string;
  /** Multiplier applied to the ball speed. */
  'Speed Multiplier'?: number;
  /** Duration of the speed boost, in seconds. */
  'Speed Boost Time'?: number;
  /** Sound played when the brick is hit. */
  'Trigger Sound'?: string;
  /** Particle generator given to the ball. */
  'Particle Gen To Give To Ball'?: string;
  /** Particle generator shown when the brick is activated. */
  'Activation Particle Gen'?: string;
}

/** Runs its steps one after the other. */
interface BrickPlugInSequence {
  __class__?: 'CBrickPlugInSequence' | 'CBrickPlugInRandomOrderSequence';
  /** Steps to run. */
  Steps: ReflexiveList<BrickPlugIn, 'Step'>;
  /** Editor-only index of the step that is currently running. */
  'Current Step Index'?: number;
  /** What to do once the last step is done. */
  'When Done'?: ScriptSequenceEnd;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Runs all of its children at once. */
interface BrickPlugInSimultaneous {
  __class__?: 'CBrickPlugInSimultaneous';
  /** Plug-ins to run. */
  'Simultaneous PlugIns': ReflexiveList<BrickPlugIn, 'Simultaneous PlugIn'>;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Runs a child at a multiple of the normal speed. */
interface BrickPlugInFastForward {
  __class__?: 'CBrickPlugInFastForward';
  /** Plug-ins to speed up. */
  'Simultaneous PlugIns'?: ReflexiveList<BrickPlugIn, 'Simultaneous PlugIn'>;
  /** Speed multiplier. */
  Speed: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Branches on a condition. */
interface BrickPlugInIf {
  __class__?: 'CBrickPlugInIf';
  /** Condition to evaluate. */
  Condition: ScriptExpression;
  /** Editor-only label of the condition. */
  'Evaluate Condition'?: string;
  /** Runs when the condition holds. */
  Then: BrickPlugIn | string;
  /** Runs otherwise. */
  Else: BrickPlugIn | string;
  /** `1` to re-evaluate the condition whenever it changes. */
  'Restart When Condition Changes'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Runs a state machine. */
interface BrickPlugInStateMachine {
  __class__?: 'CBrickPlugInStateMachine';
  /** States of the machine, keyed by the message that enters them. */
  States: ReflexiveList<BrickPlugInState, 'State'>;
}

/** One state of a {@link BrickPlugInStateMachine}. */
interface BrickPlugInState {
  __class__?: 'CState';
  /** Message that enters the state. */
  'Message To Wait For': string | number;
  /** Plug-in to run while the state is active. */
  Sequence: BrickPlugIn;
}

/** Waits, then continues. */
interface BrickPlugInWaitXSeconds {
  __class__?: 'CBrickPlugInWaitXSeconds';
  /** Seconds to wait. */
  'Time To Wait': ScriptValue;
  /** How the remaining time is drawn on the brick. */
  'Countdown Display'?: BrickPlugInPrint;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Waits for a message. */
interface BrickPlugInWaitForMessage {
  __class__?: 'CBrickPlugInWaitForMessage';
  /** Message to wait for. */
  'Message To Wait For': string | number;
}

/** Waits for a brick to be destroyed. */
interface BrickPlugInWaitForBrickToBeDestroyed {
  __class__?: 'CBrickPlugInWaitForBrickToBeDestroyed';
  /** Brick to watch. */
  'Trigger Brick': ScriptReference;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Waits for an expression to become true. */
interface BrickPlugInWaitForExpression {
  __class__?: 'CBrickPlugInWaitForExpression';
  /** Condition to wait for. */
  Condition: ScriptExpression;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Waits until the brick is hit a number of times. */
interface BrickPlugInWaitForMultipleHits {
  __class__?: 'CBrickPlugInWaitForMultipleHits';
  /** Hits required. */
  'Hits To Wait For': number;
  /** How the remaining hits are drawn on the brick. */
  'Countdown Display'?: BrickPlugInPrint;
  /** Sound played when the brick is hit. */
  'Damaged Sound'?: string;
  /** Damage absorbed per hit. */
  'Shild Damage From Hits'?: number;
}

/** Destroys the brick. */
interface BrickPlugInDeleteSelf {
  __class__?: 'CBrickPlugInDeleteSelf';
}

/** Destroys the brick, playing the destruction effect. */
interface BrickPlugInDestroySelf {
  __class__?: 'CBrickPlugInDestroySelf';
}

/** Destroys the brick once it leaves the screen. */
interface BrickPlugInDestroySelfIfOffScreen {
  __class__?: 'CBrickPlugInDestroySelfIfOffScreen';
}

/** Hides the brick. */
interface BrickPlugInHide {
  __class__?: 'CBrickPlugInHide';
  /** Fade out duration, in seconds. */
  'Fade out time': ScriptValue;
}

/** Reveals the brick. */
interface BrickPlugInReveal {
  __class__?: 'CBrickPlugInReveal';
  /** Fade in duration, in seconds. */
  'Fade in time': ScriptValue;
}

/** Hides the brick, then reveals it after a delay. */
interface BrickPlugInHideAndRevealAfterDelay {
  __class__?: 'CBrickPlugInHideAndRevealAfterDelay';
  /** Seconds to stay hidden. */
  'Time To Remain Hidden': number;
}

/** Moves the brick to a point. */
interface BrickPlugInMoveToPoint {
  __class__?: 'CBrickPlugInMoveToPoint';
  /** Destination. */
  'End Point': ScriptPosition;
  /** Duration of the move, in seconds. */
  'Time To Complete': number;
  /** `1` to ease in and out. */
  'Ease InOut'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Moves the brick to a point at a fixed speed. */
interface BrickPlugInMoveToPointAtConstantSpeed {
  __class__?: 'CBrickPlugInMoveToPointAtConstantSpeed';
  /** Destination. */
  'End Point': ScriptPosition;
  /** Speed in pixels per second. */
  Speed: number;
  /** `1` to ignore collisions. */
  'Can Move Through Other Bricks'?: number;
}

/** Moves the brick back and forth between two points. */
interface BrickPlugInMoveBetweenPoints {
  __class__?: 'CBrickPlugInMoveBetweenPoints';
  /** First point. */
  'Point 1': ScriptPosition;
  /** Second point. */
  'Point 2': ScriptPosition;
  /** How long a leg takes. */
  Speed?: MoveBetweenPointsSpeed;
  /** `1` to stop after the first leg. */
  Stop?: number | string;
  /** `1` to ease in and out. */
  'Ease InOut'?: number;
  /** Duration of one leg, in seconds. */
  'Time To Complete One Leg'?: number;
  /** Which point the brick starts at. */
  'Start Type'?: ScriptStartType;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Moves the brick along a polygon. */
interface BrickPlugInMoveAlongPath {
  __class__?: 'CBrickPlugInMoveAlongPath';
  /** Brick whose `m_Polygon` is the path. */
  Path: ScriptReference;
  /** Duration of one loop, in seconds. */
  'Time To Complete One Loop': number;
  /** Speed profile of the movement. */
  'Path Speed Type'?: ScriptPathSpeedType;
  /** `1` to stop after the first loop. */
  Stop?: string | number;
  /** How the path loops. */
  'Loop Type'?: ScriptLoopType;
  /** `1` to ease in and out. */
  'Ease InOut'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Moves the brick in a straight line. */
interface BrickPlugInMoveInDirection {
  __class__?: 'CBrickPlugInMoveInDirection';
  /** Speed in pixels per second. */
  Speed: ScriptValue;
  /** Direction, in degrees. */
  Angle: ScriptValue;
  /** Seconds to move for. */
  'Stop After'?: number;
  /** `1` to ignore collisions. */
  'Can Move Through Other Bricks'?: number;
}

/** Moves the brick away from a point. */
interface BrickPlugInMoveAwayFromPointAtConstantSpeed {
  __class__?: 'CBrickPlugInMoveAwayFromPointAtConstantSpeed';
  /** Point to flee. */
  'Point To Avoid': ScriptPosition;
  /** Distance to keep. */
  'Desired Distance': ScriptValue;
  /** Maximum distance to travel. */
  'Maximum Movement': ScriptValue;
  /** Speed in pixels per second. */
  Speed: number;
  /** `1` to ignore collisions. */
  'Can Move Through Other Bricks'?: number;
}

/** Orbits the brick around a point. */
interface BrickPlugInOrbit {
  __class__?: 'CBrickPlugInOrbit';
  /** Centre of the orbit. */
  Center: ScriptPosition;
  /** Duration of one turn. */
  Speed: OrbitSpeed;
  /** Direction of the orbit; the typo is in the file format. */
  Direcion?: ScriptDirection;
  /** `1` to stop after the first turn. */
  Stop?: number;
  /** `1` to ease in and out. */
  'Ease InOut'?: number;
  /** Duration of one turn, in seconds. */
  'Seconds Per Rotation'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Spawns bricks. */
interface BrickPlugInCreateBricks {
  __class__?: 'CBrickPlugInCreateBricks';
  /** Number of bricks to spawn. */
  'Number Of Bricks To Create': number;
  /** Delay before the first brick. */
  'Delay Before First Creation'?: number;
  /** Delay between two bricks. */
  'Delay Between Each Creation'?: number;
  /** Style sheet of the spawned bricks. */
  'Create Brick Style': string;
  /** Template of the spawned bricks, or a reference to one. */
  'Create Brick Details': LevelBrick | string;
  /** Whether the bricks are created in front or behind the layer. */
  'Z Order'?: ScriptZOrder;
  /** Facing of the spawned bricks. */
  Direction?: FaceAngle;
  /** Scale of the spawned bricks. */
  Scale?: ScaleType;
  /** Suffix appended to the name of the spawned bricks. */
  'Name Suffix'?: string | ScriptValue;
  /** `1` to copy the local variables of the source brick. */
  'Copy Local Variabled Onto Created Brick'?: number;
}

/** Turns the brick into another style. */
interface BrickPlugInChangeBrick {
  __class__?: 'CBrickPlugInChangeBrick';
  /** Delay before the change, in seconds. */
  'Delay Before Change'?: number;
  /** Remaining time before the change. */
  'Seconds Remaining Before Change'?: number;
  /** `1` when the change was requested from a script. */
  'It Is Time ToChange ASAP'?: number;
  /** `1` to destroy the brick once the change is done. */
  'Delete Self When Done'?: number;
  /** `1` to change the neighbours too. */
  'Also Change Similar Neighbors'?: number;
  /** New style sheet. */
  'Change To Brick Style'?: string;
  /** Sound played on change. */
  'Change Sound'?: string;
  /** Particle generator shown on change. */
  'Change Particle Generator'?: string;
  /** Effect played on change. */
  'Change Effect'?: string;
}

/** Changes the neighbours when the brick is destroyed. */
interface BrickPlugInChangeNeighborsWhenDestroyed {
  __class__?: 'CBrickPlugInChangeNeighborsWhenDestroyed';
  /** Style to change the neighbours into. */
  'Change To Brick Style'?: string;
  /** Style the neighbours must have to be changed. */
  'Change From Brick Style'?: string;
  /** Sound played on change. */
  'Change Sound'?: string;
  /** Particle generator shown on change. */
  'Change Particle Generator'?: string;
  /** Effect played on change. */
  'Change Effect'?: string;
}

/** Turns the brick into another style after a delay. */
interface BrickPlugInChangeSelfAfterDelay {
  __class__?: 'CBrickPlugInChangeSelfAfterDelay';
  /** Delay, in update ticks. */
  'Updates Until Change': number;
  /** New style sheet. */
  'Change To Brick Style': string;
}

/** Fires a projectile. */
interface BrickPlugInFireProjectile {
  __class__?: 'CBrickPlugInFireProjectile';
  /** Editor-only label of the firing condition. */
  Condition?: string | ScriptExpression;
  /** Kind of projectile. */
  'Shot Type'?: string;
  /** Number of projectiles to fire. */
  'Number Of Projectiles To Fire'?: number;
  /** Delay before the first shot. */
  'Delay Before First Fire'?: number;
  /** Delay between two shots. */
  'Delay Between Each Fire'?: number;
  /** Projectiles per burst. */
  'Shots Per Burst'?: number;
  /** Delay between two bursts. */
  'Delay Between Each Burst'?: number;
  /** Name of the shot sequence. */
  'Shot Sequence'?: string;
  /** Sound played when firing. */
  'Shot Sound'?: string;
  /** Sound played by the big gun. */
  'Big Gun Shot Audio'?: string;
  /** Sound played by the stinger missile. */
  'Stinger Missile Shot Audio'?: string;
  /** Speed of the projectile. */
  'Shot Speed'?: number;
  /** Firing direction. */
  Direction?: ProjectileAngle;
}

/** Turns the brick into a gun. */
interface BrickPlugInGun {
  __class__?: 'CBrickPlugInGun';
  /** Name of the firing sequence. */
  'Gun Sequence'?: string;
  /** Firing angle, in degrees. */
  Angle?: number;
}

/** Drops power-ups. */
interface BrickPlugInDropPowerup {
  __class__?: 'CBrickPlugInDropPowerup';
  /** Number of power-ups to drop. */
  'Number Of Power-ups To Drop'?: number;
  /** Delay before the first drop. */
  'Delay Before First Drop'?: number;
  /** Delay between two drops. */
  'Delay Between Each Drop'?: number;
  /** Power-ups to drop. */
  'Forced Power-Ups'?: ReflexiveList<string, 'Forced Power-Up'>;
  /** Power-ups that must never drop. */
  'Disallowed Power-Ups'?: ReflexiveList<string, 'Disallowed'>;
  /** `1` when the brick may not drop a level breaker. */
  'Disallowed Level Breakers'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Runs an action on a timer. */
interface BrickPlugInTriggerActionEveryXSeconds {
  __class__?: 'CBrickPlugInTriggerActionEveryXSeconds';
  /** Period, in seconds. */
  'Time To Wait': number;
  /** Action to run. */
  Action: ScriptAction | string;
  /** Maximum number of runs, or `Infinite`. */
  'Repeat Limit'?: string | number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Runs an action when the brick is destroyed. */
interface BrickPlugInTriggerActionWhenDestroyed {
  __class__?: 'CBrickPlugInTriggerActionWhenDestroyed';
  /** Action to run. */
  Action: ScriptAction | string;
}

/** Runs an action when the brick is hit. */
interface BrickPlugInTriggerActionWhenHit {
  __class__?: 'CBrickPlugInTriggerActionWhenHit';
  /** Action to run. */
  Action: ScriptAction | string;
  /** Cooldown between two triggers, in seconds. */
  'Retrigger Disallow Time'?: number;
}

/** Shows a value on top of the brick. */
interface BrickPlugInDisplayValue {
  __class__?: 'CBrickPlugInDisplayValue';
  /** Value to draw. */
  Value: ScriptExpression;
  /** How to draw it. */
  Display: BrickPlugInPrint;
}

/** Draws a value on top of a brick. */
interface BrickPlugInPrint {
  __class__?: 'CPrintPlugInNone' | 'CPrintPlugInDrawDots' | 'CPrintPlugInPrintFont' | string;
  /** `1` to match the size and rotation of the brick. */
  'Match Bricks Size And Rotation'?: number;
  /** Offset of the text. */
  Position?: [number, number];
  /** Spacing of the dots. */
  Spacing?: [number, number];
  /** Image used by the dot renderer. */
  'Dot Image'?: FrameSelector;
  /** Font name, relative to `Resources/Fonts/`. */
  Font?: string;
  /** Offset of the text. */
  Offset?: [number, number];
  /** Horizontal alignment of the text. */
  Justification?: ScriptJustification;
  /** `1` to fill the background. */
  'Draw Background'?: number;
  /** `[r, g, b]` of the text. */
  'Fill Color'?: [number, number, number];
  /** `[r, g, b]` of the outline. */
  'Outline Color'?: [number, number, number];
  /** Width at which the text wraps. */
  'Wrap Width'?: string | number;
}

/** Shows a floating text. */
interface BrickPlugInSpawnFloatingText {
  __class__?: 'CBrickPlugInSpawnFloatingText';
  /** Text to show. */
  Message: ScriptExpression;
  /** Offset from the brick. */
  'Posiiton Offset'?: [number, number];
}

/** Shows a starfish. */
interface BrickPlugInStarFish {
  __class__?: 'CBrickPlugInStarFish';
  /** Kind of starfish. */
  Type?: ScriptStarfishType;
  /** Offset from the brick. */
  'Position Offset'?: [number, number];
  /** Animation of the starfish. */
  Animation?: FrameSelector;
  /** `1` to match the size and rotation of the brick. */
  'Match Bricks Size And Rotation'?: number;
  /** Image of the starfish. */
  Image?: string;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A spring. */
interface BrickPlugInSpring {
  __class__?: 'CBrickPlugInSpring';
  /** Points of the spring. */
  'Points List'?: ReflexiveList<[number, number], 'Points'>;
}

/** Blends between two points. */
interface BrickPlugInBlendPositions {
  __class__?: 'CBrickPlugInBlendPositions';
  /** First point. */
  'Point 1': ScriptPosition;
  /** Second point. */
  'Point 2': ScriptPosition;
  /** `1` to rotate with the blend. */
  Rotate?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Copies the movement of another brick. */
interface BrickPlugInMimicMovement {
  __class__?: 'CBrickPlugInMimicMovement';
  /** Brick to copy. */
  Guide: ScriptReference;
  /** `[x, y]` scale of the copied movement. */
  'Scale Movement'?: [number, number];
  /** `1` to copy the rotation. */
  'Rotate Movement'?: number;
  /** `1` to mirror the movement horizontally. */
  'Flip Movement Horizontally'?: number;
  /** `1` to mirror the movement vertically. */
  'Flip Movement Vertically'?: number;
}

/** Destroys the bricks near a point. */
interface BrickPlugInDestroyBricksNearPoint {
  __class__?: 'CBrickPlugInDestroyBricksNearPoint';
  /** Radius of the blast. */
  Range: number;
  /** Delay before the blast. */
  Delay: number;
  /** `1` to hide the explosion. */
  'Supress Explosion'?: number;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** Turns the brick poisonous. */
interface BrickPlugInPoisoned {
  __class__?: 'CBrickPlugInPoisoned';
  /** Name of the speed-up sequence. */
  'Speed Up Sequence'?: string;
  /** Multiplier applied while poisoned. */
  'Speed Multiplier'?: number;
  /** Duration of the boost, in seconds. */
  'Speed Boost Time'?: number;
  /** Sound played when the ball is poisoned. */
  'Trigger Sound'?: string;
  /** Particle generator given to the ball. */
  'Particle Gen To Give To Ball'?: string;
  /** Particle generator shown when the brick is activated. */
  'Activation Particle Gen'?: string;
  /** Mask of the poisoned effect. */
  'Poisoned Effect Mask'?: string;
  /** Overlay of the poisoned effect. */
  'Poisoned Effect Overlay'?: string;
}

/** Exposes an expression so it can be debugged in the editor. */
interface BrickPlugInExpressionTester {
  __class__?: 'CBrickPlugInExpressionTester';
  /** Expressions to evaluate. */
  Expressions?: ReflexiveList<ScriptExpression, 'Expression'>;
  /** `1` to draw the value on the brick. */
  'Show Expression'?: number;
}

/**
 * Any node of the behaviour tree of a brick.
 *
 * The union is open on purpose: a level written by a newer editor build still
 * type-checks, it just falls back to the base shape.
 */
type BrickPlugIn =
  | BrickPlugAcid
  | BrickPlugInBlendPositions
  | BrickPlugInChangeBrick
  | BrickPlugInChangeNeighborsWhenDestroyed
  | BrickPlugInChangeSelfAfterDelay
  | BrickPlugInCreateBricks
  | BrickPlugInDeleteSelf
  | BrickPlugInDestroyBricksNearPoint
  | BrickPlugInDestroySelf
  | BrickPlugInDestroySelfIfOffScreen
  | BrickPlugInDisplayValue
  | BrickPlugInDropPowerup
  | BrickPlugInExpressionTester
  | BrickPlugInFastForward
  | BrickPlugInFireProjectile
  | BrickPlugInGun
  | BrickPlugInHide
  | BrickPlugInHideAndRevealAfterDelay
  | BrickPlugInIf
  | BrickPlugInMimicMovement
  | BrickPlugInMoveAlongPath
  | BrickPlugInMoveAwayFromPointAtConstantSpeed
  | BrickPlugInMoveBetweenPoints
  | BrickPlugInMoveInDirection
  | BrickPlugInMoveToPoint
  | BrickPlugInMoveToPointAtConstantSpeed
  | BrickPlugInOrbit
  | BrickPlugInParticleSystem
  | BrickPlugInPoisoned
  | BrickPlugInReveal
  | BrickPlugInSequence
  | BrickPlugInSimultaneous
  | BrickPlugInSpeedUp
  | BrickPlugInSpawnFloatingText
  | BrickPlugInSpring
  | BrickPlugInStarFish
  | BrickPlugInStateMachine
  | BrickPlugInTriggerActionEveryXSeconds
  | BrickPlugInTriggerActionWhenDestroyed
  | BrickPlugInTriggerActionWhenHit
  | BrickPlugInWaitForBrickToBeDestroyed
  | BrickPlugInWaitForExpression
  | BrickPlugInWaitForMessage
  | BrickPlugInWaitForMultipleHits
  | BrickPlugInWaitXSeconds;
