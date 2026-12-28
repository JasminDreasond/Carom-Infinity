/// <reference path="./reflexive.d.ts" />
/// <reference path="./level-decoration.d.ts" />
/// <reference path="./level-plugin.d.ts" />
/// <reference path="./level-script.d.ts" />

/**
 * One playable round.
 *
 * The name is the one the game uses (`CBrickLayout`), not a level pack: a
 * `.RicochetI` file is a list of these, and a bare `.Ricochet` file is one of
 * them. The board is 800x600 units and the origin is the top-left corner, so a
 * brick position is a pixel offset, not a grid cell.
 */
interface BrickLayout {
  /** Discriminator; absent on a few hand-edited files. */
  __class__?: 'CBrickLayout';
  /**
   * Name shown by the level browser.
   *
   * Typed `string | number` because the coercer turns a name that happens to
   * look like a number (`"1"`) into one.
   */
  'Display Name'?: string | number;
  /** Round author, shown by the level browser. */
  Author?: string | number;
  /** Free-form notes; the editor exposes five of them. */
  'Note 1'?: string | number;
  /** @see Note 1 */
  'Note 2'?: string | number;
  /** @see Note 1 */
  'Note 3'?: string | number;
  /** @see Note 1 */
  'Note 4'?: string | number;
  /** @see Note 1 */
  'Note 5'?: string | number;
  /** Where the round came from, e.g. `Yoshi/1-Minute Mayhem/1`. */
  Source?: string | number;
  /**
   * Background to render behind the bricks.
   *
   * A path below `Resources/`, usually `Environments/<Set>/<Image>`, or
   * `Environments/!None` for a flat {@link CanvasColor}.
   */
  'Background Type'?: string;
  /** `[r, g, b]` behind everything, when {@link BackgroundType} has no image. */
  'Blank Background Color'?: [number, number, number];
  /** `[r, g, b]` of the play area, used by the level browser thumbnails. */
  'Canvas Color'?: [number, number, number];
  /** Highest brick identifier the editor handed out; purely informational. */
  'Last Brick ID Assigned'?: number;
  /** Whether the poisonous spaceship may spawn in this round. */
  'Allow Poisonous Spaceship'?: number;
  /** Whether the bombing spaceship may spawn in this round. */
  'Allow Bombing Spaceship'?: number;
  /** Editor-only: hides the brick layer of the round. */
  'Skip Brick Layer'?: number;
  /** Power-ups handed out at the start of the round. */
  'Automatic Power Ups'?: ReflexiveList<string, 'Automatic'>;
  /** Disables the automatic power-ups for this round. */
  'Disallow Automatic Power-Ups'?: number;
  /** Disables every level breaker for this round. */
  'Disallow All Level Breakers'?: number;
  /** Power-ups that must never drop in this round. */
  'Disallowed Power-Ups'?: ReflexiveList<string, 'Disallowed'>;
  /** Probability (`0`–`1`) of a conditional extra life. */
  'Additional Chance Of Getting Conditional Extra Life'?: number;
  /** Every brick, decoration and position marker of the round. */
  Bricks?: ReflexiveList<LevelBrick, 'Brick'>;
  /** Editor scratch space, including the lottery tables. */
  'Dynamic Properties'?: DynamicProperties;
  /** Legacy spelling accepted by the hand-written fixtures. */
  DynamicProperties?: DynamicProperties;
  /** `[x, y]` the editor centres the thumbnail capture on. */
  'Capture Center'?: [number, number];
  /** Width of the thumbnail capture rectangle. */
  'Capture Width'?: number;
  /** Editor-only: draws the capture rectangle. */
  'Show Capture Rect'?: number;
  /** Editor-only: recaptures the thumbnail on the next save. */
  'Automatic Thumbnail'?: number;
  /** JPEG quality of {@link CompressedThumbnail}. */
  'Compression Quality'?: number;
  /** Whether the thumbnail is resampled with a sharp filter. */
  'Sharp Thumbnail'?: number;
  /** CRC of the layout when the thumbnail was captured. */
  CRCOfLayoutAtTimeOfLastCatupre?: number;
  /** CRC of the layout the last time it was completed. */
  'Has Been Completed With CRC'?: number;
  /** CRC of the layout the last time it was five-ringed. */
  'Got 5 Rings With CRC'?: number;
  /** CRC of the layout the last time it was saved. */
  'CRC When Saved'?: number;
  /** Human-readable editor build, e.g. `Ricochet Infinity Version 3 Build 62`. */
  'Name Of Editor Used'?: string;
  /** Numeric editor build, e.g. `62`. */
  'Version Of Editor Used'?: number;
  /** Whether the layout was tested with the current editor build. */
  'Was Current Version Tested'?: number;
  /** Best possible number of rings; used by the level browser. */
  'Best Number Of Rings'?: number;
  /**
   * Embedded JPEG thumbnail.
   *
   * The parser keeps the `N bytes of binary in ASCII esc` block verbatim, so
   * this is either a {@link ReflexiveBinaryBlock} or, in a hand-edited file,
   * the literal `0 bytes of binary in ASCII esc` string.
   */
  'Compressed Thumbnail'?: ReflexiveBinaryBlock | string;
  /**
   * Background artwork of the round.
   *
   * The editor writes an empty string when the round has no background at all,
   * which is why the field is not just {@link DecorationSet}.
   */
  DecorationSet?: DecorationSet | string;
  /** {@link DecorationSet} projected onto the canvas, cached by the editor. */
  ProjectedToCanvasDecorationSet?: DecorationSet | string;
  /** Frames to wait before the brick layer runs its first update. */
  'Number Of Frames To Update Before Brick Layer'?: number;
  /** Music track, or a picker when the round chooses one at runtime. */
  'Music To Play'?: MusicPicker;
  /** Fast-forwards while nothing is on screen. */
  'FF When Nothing On Screem'?: number;
  /** Seconds of inactivity before the fast-forward kicks in. */
  'Seconds Of Nothing Before FF'?: number;
  /** Fast-forward multiplier. */
  'FastForward Speed'?: number;
  /** Editor-only: the round was opened by the retail editor. */
  'Has Been Edited In Ricochet Infinity'?: number;
  /** Statistics recorded by the last play test. */
  'Play Log Stats'?: PlayLogStats | string;
  /**
   * Named brick layers the round can hand to a brick.
   *
   * The editor also stores a placeholder string here, which is why the items
   * are not always a full round.
   */
  'Brick Layer Effects'?: ReflexiveList<BrickLayout | string, 'Brick Layer Effect'>;
}

/**
 * Alias for {@link BrickLayout}, for modules whose class name shadows the
 * global interface.
 */
type BrickLayoutDocument = BrickLayout;

/**
 * Fields every brick has, whatever its `__class__` is.
 *
 * A brick is anything with a `Brick Position`: a real brick, a decoration
 * helper or a position marker. The engine serialises the whole object, so a
 * brick only writes the fields its class needs on top of these.
 */
interface BrickBase {
  /** Absolute position inside the 800x600 board, in pixels. */
  'Brick Position': [number, number];
  /** Sprite sheet of the brick, relative to `Resources/Bricks/`. */
  'Style Sheet': string;
  /** Horizontal scale, `1` being the natural size. */
  'Scale X'?: number;
  /** Vertical scale, `1` being the natural size. */
  'Scale Y'?: number;
  /** Rotation, in degrees. */
  Rotate?: number;
  /** `[r, g, b]` tint applied to the sprite sheet. */
  Tint?: [number, number, number];
  /**
   * Name used by {@link ScriptReference} to target this brick.
   *
   * The editor writes a number when the level only has unnamed bricks, which
   * is why the type is not just `string`.
   */
  Name?: string | number;
  /** Behaviour tree of the brick; see {@link BrickPlugIn}. */
  PlugIns?: BrickPlugIn;
  /** Per-brick scratch space used by the editor. */
  'Dynamic Properties'?: DynamicProperties;
  /** `1` when the brick was created at runtime by a brick layer. */
  'Spawned by Brick Layer'?: number;
  /** `1` when the player ship may ram the brick to destroy it. */
  'Should Be Destroyed If Hit By Player Ship'?: number;
}

/** A plain indestructible brick. */
interface BrickNormal extends BrickBase {
  __class__?: 'CBrickNormal';
}

/** A brick that needs several hits from the same side. */
interface BrickNHitSide extends BrickBase {
  __class__?: 'CBrickNHitSide';
  /** Hits the brick still takes before breaking. */
  'Hit Count'?: number;
  /** Partial hit accumulation on each side of the brick. */
  'Partial Hit Accumulation'?: number;
  /** Hits absorbed while the brick is indestructible. */
  'Indestructible Hit Count'?: number;
}

/** A brick that cannot be destroyed by normal means. */
interface BrickNearlyIndestructible extends BrickBase {
  __class__?: 'CBrickNearlyIndestructible';
}

/** A brick that survives everything until the level is cleared. */
interface BrickOptional extends BrickBase {
  __class__?: 'CBrickOptional';
}

/** A collectable coin. */
interface BrickCoin extends BrickBase {
  __class__?: 'CBrickCoin';
}

/** A brick that explodes and damages its neighbours. */
interface BrickExploder extends BrickBase {
  __class__?: 'CBrickExploder';
}

/** A brick that drops a power-up when destroyed. */
interface BrickPowerup extends BrickBase {
  __class__?: 'CBrickPowerup';
  /** Power-ups this brick is forced to drop. */
  'Forced Power-Ups'?: ReflexiveList<string, 'Forced Power-Up'>;
  /** Power-ups this brick must never drop. */
  'Disallowed Power-Ups'?: ReflexiveList<string, 'Disallowed'>;
  /** `1` when the brick may not drop a level breaker. */
  'Disallowed Level Breakers'?: number;
}

/** A brick that hands out a power-up on contact instead of on destruction. */
interface BrickInstantPowerUp extends BrickBase {
  __class__?: 'CBrickInstantPowerUp';
  /** Power-up granted on contact. */
  'Power-Up'?: string;
  /** Number of times the brick may be used. */
  'Maximum Uses'?: string | number;
}

/** A brick that deflects the ball. */
interface BrickBallDeflector extends BrickBase {
  __class__?: 'CBrickBallDeflector';
}

/** A brick that spawns extra balls. */
interface BrickBallFactory extends BrickBase {
  __class__?: 'CBrickBallFactory';
  /** Number of balls to spawn. */
  'Balls To Generate'?: number | string;
}

/** A brick that changes the ball into something else. */
interface BrickChangeArea extends BrickBase {
  __class__?: 'CBrickChangeArea';
  /** Style sheet the ball turns into. */
  'Change To Brick Style'?: string;
}

/** A brick that permanently stops a factory. */
interface BrickFactoryShutdown extends BrickBase {
  __class__?: 'CBrickFactoryShutdown';
}

/** A brick that spawns other bricks. */
interface BrickFactory extends BrickBase {
  __class__?: 'CBrickFactory';
  /** Style sheet of the spawned bricks. */
  'Generate Brick Style'?: string;
  /** Template of the spawned bricks, or a reference to one. */
  'Generate Brick Details'?: LevelBrick | string;
  /** Remaining movement carried over between frames. */
  'Factory Movement Left Over'?: [number, number];
  /** Number of bricks the factory still has to produce. */
  'Number of bricks to generate'?: number;
}

/** A brick that floats around the board. */
interface BrickFloatingBall extends BrickBase {
  __class__?: 'CBrickFloatingBall';
}

/** A brick that shoots at the player. */
interface BrickGun extends BrickBase {
  __class__?: 'CBrickGun';
  /** Firing angle, in degrees. */
  Angle?: number;
}

/** A brick that awards a random power-up. */
interface BrickLottery extends BrickBase {
  __class__?: 'CBrickLottery';
  /** Index into the round lottery table. */
  'Power-Up List Start Index'?: number | string;
}

/** A magnetic brick. */
interface BrickMagnetic extends BrickBase {
  __class__?: 'CBrickMagnetic';
  /** Speed at which the brick snaps into place. */
  'Move Speed'?: number;
  /** `1` when the magnet is on. */
  Activated?: number;
}

/** A brick that can be toggled on and off. */
interface BrickOnOff extends BrickBase {
  __class__?: 'CBrickOnOff';
  /** `1` when the brick is on. */
  Activated?: number;
}

/** A free-form polyline used as a movement path. */
interface BrickPathPolygon extends BrickBase {
  __class__?: 'CBrickPathPolygon';
  /** Flat `[x0, y0, x1, y1, ...]` list of points, relative to the brick. */
  m_Polygon?: number[] | string;
  /** `1` when the path is smoothed into a curve. */
  'Curved Path'?: number;
}

/** The poisonous spaceship. */
interface BrickPoisonousSpaceship extends BrickBase {
  __class__?: 'CBrickPoisonousSpaceship';
  /** Plug-in cloned onto the bricks the ship creates. */
  'Brick Plug In To Clone'?: BrickPlugIn | string;
  /** Power-up dropped when the ship is destroyed. */
  'Power Up To Drop'?: string;
  /** Seconds until the ship drops its power-up. */
  'Seconds To Drop Power Up'?: number;
  /** Name of the bomb sequence to play. */
  'Bomb Sequence'?: string;
  /** Offset the bombs are spawned at. */
  'Bomb Position'?: [number, number];
  /** Vertical offset applied while the bombs reload. */
  'Bomb Reload Y Offset'?: number;
  /** Seconds between two bombs. */
  'Seconds To Reload'?: number;
}

/**
 * An invisible named point.
 *
 * Markers are the anchor every script targets by name, which is why
 * {@link BrickBase.Name} is meaningful even though the brick never renders.
 */
interface BrickPositionMarker extends BrickBase {
  __class__?: 'CBrickPositionMarker';
}

/** A brick that slides along a rail. */
interface BrickRail extends BrickBase {
  __class__?: 'CBrickRail';
  /** Speed of the rail, in pixels per second. */
  'Move Speed'?: number;
}

/** A brick that shreds the ball. */
interface BrickShredder extends BrickBase {
  __class__?: 'CBrickShredder';
}

/** The brick slayer power-up target. */
interface BrickSlayer extends BrickBase {
  __class__?: 'CBrickSlayer';
  /** `1` while the slayer can be destroyed. */
  'Destruction Enabled'?: number;
}

/** A brick that splits into other bricks when destroyed. */
interface BrickSplitN extends BrickBase {
  __class__?: 'CBrickSplitN';
}

/** A brick that changes the ball speed. */
interface BrickSpeedChange extends BrickBase {
  __class__?: 'CBrickSpeedChange';
  /** Duration of the speed change, in seconds. */
  'Speed Boost Time'?: number;
}

/** The goal of the starfish mode. */
interface BrickStarfishGoal extends BrickBase {
  __class__?: 'CBrickStarfishGoal';
}

/** A switch the player has to hit. */
interface BrickSwitch extends BrickBase {
  __class__?: 'CBrickSwitch';
}

/** A teleporter. */
interface BrickTeleporter extends BrickBase {
  __class__?: 'CBrickTeleporter';
  /** Forced launch angle, in degrees, or `Random`. */
  'Force Launch Angle'?: string | number;
}

/** A ball trapped inside a brick. */
interface BrickTrappedBall extends BrickBase {
  __class__?: 'CBrickTrappedBall';
  /** Angle the ball is released at, in degrees. */
  'Starting Angle'?: number;
  /** Speed the ball is released at. */
  'Starting Speed'?: number;
}

/** A brick that nudges the ball. */
interface BrickNudge extends BrickBase {
  __class__?: 'CBrickNudge';
  /** Remaining movement carried over between frames. */
  'Nudge Movement Left Over'?: [number, number];
}

/** A brick that fires at the player. */
interface BrickConcussion extends BrickBase {
  __class__?: 'CBrickConcussion';
  /** Multiplier applied to the push the brick applies. */
  'Force Multiplier'?: number;
}

/**
 * Any brick of a round.
 *
 * The engine is a plugin system: the `__class__` of the object picks the
 * behaviour and every variant only adds a handful of fields on top of
 * {@link BrickBase}. The union is not closed with `never` on purpose — a level
 * written by a newer editor build must still type-check.
 */
type LevelBrick =
  | BrickBallDeflector
  | BrickBallFactory
  | BrickChangeArea
  | BrickCoin
  | BrickConcussion
  | BrickExploder
  | BrickFactory
  | BrickFactoryShutdown
  | BrickFloatingBall
  | BrickGun
  | BrickInstantPowerUp
  | BrickLottery
  | BrickMagnetic
  | BrickNearlyIndestructible
  | BrickNHitSide
  | BrickNormal
  | BrickNudge
  | BrickOnOff
  | BrickOptional
  | BrickPathPolygon
  | BrickPoisonousSpaceship
  | BrickPositionMarker
  | BrickPowerup
  | BrickRail
  | BrickShredder
  | BrickSlayer
  | BrickSpeedChange
  | BrickSplitN
  | BrickStarfishGoal
  | BrickSwitch
  | BrickTeleporter
  | BrickTrappedBall;

/** Editor-only canvas state serialized with a level. */
interface CanvasInstanceData {
  __class__?: 'CCanvasInstanceData';
  /** Fraction of the canvas opacity that has been painted. */
  fraction?: number;
  /** Opacity applied to the paint, from `0` to `100`. */
  'Paint Opacity'?: number;
}

/**
 * Scratch space the editor hangs off a brick, a plug-in or an expression.
 *
 * `__class__` is the version of the block, not a class name, so it is typed
 * as a number here.
 */
interface DynamicProperties {
  /** Version of the block; always `1` in the shipped files. */
  __class__?: number;
  /** Free-form note the editor shows in the property grid. */
  Comment?: string;
  /** Lottery tables the level hands out. */
  'Lottery Lists'?: LotteryLists;
}

/** The lottery tables of a level. */
interface LotteryLists {
  __class__?: 'CLotteryLists';
  'Lottery Lists List'?: ReflexiveList<LotteryList, 'Lottery Lists'>;
}

/** One lottery table: a named pool of power-ups. */
interface LotteryList {
  __class__?: 'CLotteryList';
  /** Name the bricks reference, e.g. `LotteryBlue`. */
  'Group Name'?: string;
  /** Power-ups in the pool, in draw order. */
  'Powerup Indexes List'?: ReflexiveList<string, 'Powerup'>;
}

/** Statistics recorded the last time the round was played. */
interface PlayLogStats {
  __class__?: 'CPlayLogStats';
  /** Lives the player lost. */
  LivesLost?: number;
  /** Number of times the play log was recalled. */
  RecallUpdates?: number;
}
