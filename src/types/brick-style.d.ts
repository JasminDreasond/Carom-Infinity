/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.BrickStyleSheet` definition (every `.BrickStyleSheet` file under
 * `Resources/Brick Style Sheets`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted. Most keys are optional because a sheet only overrides
 * the fields it cares about.
 */
interface BrickStyle extends ReflexiveObject {
  /** Sound played when the brick is destroyed. */
  'Activate Sound'?: string;
  /** `1` when the brick starts activated. */
  'Activated By Default'?: number;
  /** Sequence shown while the brick is activated. */
  'Activated Sequence'?: string;
  /** Sound played when the brick is activated. */
  'Activated Sound'?: string;
  /** Particle generator spawned when the brick is activated. */
  'Activation Particle Gen'?: string;
  /** Sequence shown after the brick is destroyed. */
  'Alternate Destroyed Seq'?: string;
  /** Sequence shown while the brick attracts the ball. */
  'Attracting Sequence'?: string;
  /** Sequence used for the blank power-up layer. */
  'Blank Power Up Layer'?: string;
  /**
   * Spaceship spawned by the brick, if any.
   *
   * A plain `string` names a shared spaceship definition; the object form
   * inlines the whole spaceship in the sheet.
   */
  'Bombing Spaceship To Spawn'?: string | ReflexiveObject;
  /** `1` when the brick cannot be destroyed. */
  Indestructible?: number;
  /** Power-up dropped when the brick is destroyed. */
  'Power Up To Drop'?: string;
  /** Number of hits the brick takes before it breaks. */
  'Hit Points'?: number;
  /** Sequence drawn for the brick. */
  Sequence?: string;
  /** Editor property `Additional Unlock Overlay Sequence`. */
  'Additional Unlock Overlay Sequence'?: string;
  /** Editor property `Bonus Count Up Sound`. */
  'Bonus Count Up Sound'?: string;
  /** Editor property `Bottom`. */
  Bottom?: string;
  /** Editor property `Break Particle Gen`. */
  'Break Particle Gen'?: string;
  /** Editor property `Break Particle Types`. */
  'Break Particle Types'?: ReflexiveValue;
  /** Editor property `Brick Layer`. */
  'Brick Layer'?: string;
  /** Editor property `Change Powerup Delay For Effect`. */
  'Change Powerup Delay For Effect'?: number;
  /** Editor property `Change Powerup Sound Index`. */
  'Change Powerup Sound Index'?: string;
  /** Editor property `Change X Radius`. */
  'Change X Radius'?: number;
  /** Editor property `Change Y Radius`. */
  'Change Y Radius'?: number;
  /** Editor property `Coins Needed For Extra Life`. */
  'Coins Needed For Extra Life'?: number;
  /** Editor property `Coins Per Level`. */
  'Coins Per Level'?: number;
  /** Editor property `Collision Poly`. */
  'Collision Poly'?: number[] | string;
  /** Editor property `Completed Sound`. */
  'Completed Sound'?: string;
  /** Editor property `Concussion Delay`. */
  'Concussion Delay'?: number;
  /** Editor property `Concussion X Radius`. */
  'Concussion X Radius'?: number;
  /** Editor property `Concussion Y Radius`. */
  'Concussion Y Radius'?: number;
  /** Editor property `Damaged Sound`. */
  'Damaged Sound'?: string;
  /** Editor property `Deactivated Sound`. */
  'Deactivated Sound'?: string;
  /** Editor property `Default Lottery List`. */
  'Default Lottery List'?: ReflexiveValue;
  /** Editor property `Default Tint`. */
  'Default Tint'?: number[];
  /** Editor property `Delay`. */
  Delay?: number;
  /** Editor property `Description`. */
  Description?: string;
  /** Editor property `Destroyed Seq`. */
  'Destroyed Seq'?: string;
  /** Editor property `Destroyed Sequence`. */
  'Destroyed Sequence'?: string;
  /** Editor property `Destroyed Sound`. */
  'Destroyed Sound'?: string;
  /** Editor property `Destroyed Sound Index`. */
  'Destroyed Sound Index'?: string;
  /** Editor property `Destroyed Tutorial`. */
  'Destroyed Tutorial'?: string;
  /** Editor property `Direction`. */
  Direction?: number[];
  /** Editor property `Disatnce To Move Per Animation Loop`. */
  'Disatnce To Move Per Animation Loop'?: number;
  /** Editor property `Distance Between Power Up Centers`. */
  'Distance Between Power Up Centers'?: number;
  /** Editor property `Distance From Bottom Of Screen To Bounce`. */
  'Distance From Bottom Of Screen To Bounce'?: number;
  /** Editor property `Drag Applied`. */
  'Drag Applied'?: number;
  /** Editor property `Drop Powerup Sound Index`. */
  'Drop Powerup Sound Index'?: string;
  /** Editor property `Earned Extra Life Tutorial`. */
  'Earned Extra Life Tutorial'?: string;
  /** Editor property `Editor Button Sequence`. */
  'Editor Button Sequence'?: string;
  /** Editor property `Editor Sequence`. */
  'Editor Sequence'?: string;
  /** Editor property `Enter Sound Index`. */
  'Enter Sound Index'?: string;
  /** Editor property `Exit Sound Index`. */
  'Exit Sound Index'?: string;
  /** Editor property `Explosion Delay`. */
  'Explosion Delay'?: number;
  /** Editor property `Explosion X Radius`. */
  'Explosion X Radius'?: number;
  /** Editor property `Explosion Y Radius`. */
  'Explosion Y Radius'?: number;
  /** Editor property `Extra Life Message 1`. */
  'Extra Life Message 1'?: string;
  /** Editor property `Extra Life Message 2`. */
  'Extra Life Message 2'?: string;
  /** Editor property `Extra Life Sound`. */
  'Extra Life Sound'?: string;
  /** Editor property `Film Strip Layer`. */
  'Film Strip Layer'?: string;
  /** Editor property `Force Multiplied On Hit By Ball`. */
  'Force Multiplied On Hit By Ball'?: number;
  /** Editor property `Force at Wave Center`. */
  'Force at Wave Center'?: number;
  /** Editor property `Force at Wave Edge`. */
  'Force at Wave Edge'?: number;
  /** Editor property `Generate Seq`. */
  'Generate Seq'?: string;
  /** Editor property `Generate Sound`. */
  'Generate Sound'?: string;
  /** Editor property `Got All Coins Bonus Coins`. */
  'Got All Coins Bonus Coins'?: number;
  /** Editor property `Got All Coins Bonus Points`. */
  'Got All Coins Bonus Points'?: number;
  /** Editor property `Got All Coins On Level Message 1`. */
  'Got All Coins On Level Message 1'?: string;
  /** Editor property `Got All Coins On Level Message 2`. */
  'Got All Coins On Level Message 2'?: string;
  /** Editor property `Got All Coins On Level Sound`. */
  'Got All Coins On Level Sound'?: string;
  /** Editor property `Got All Coins On Level Tutorial`. */
  'Got All Coins On Level Tutorial'?: string;
  /** Editor property `Grid Polygon`. */
  'Grid Polygon'?: number[] | string;
  /** Editor property `Group Name`. */
  'Group Name'?: string;
  /** Editor property `Hit Image`. */
  'Hit Image'?: ReflexiveValue;
  /** Editor property `Hit Image Variation A`. */
  'Hit Image Variation A'?: ReflexiveValue;
  /** Editor property `Hit Image Variation B`. */
  'Hit Image Variation B'?: ReflexiveValue;
  /** Editor property `Hit Tutorial`. */
  'Hit Tutorial'?: string;
  /** Editor property `Horizontal Movement Speed`. */
  'Horizontal Movement Speed'?: number;
  /** Editor property `Idle Particle Generator`. */
  'Idle Particle Generator'?: string;
  /** Editor property `Idle Sequence`. */
  'Idle Sequence'?: string;
  /** Editor property `Indestructible Sound`. */
  'Indestructible Sound'?: string;
  /** Editor property `Indestructible Sound Index`. */
  'Indestructible Sound Index'?: string;
  /** Editor property `InstantPowerUping Sequence`. */
  'InstantPowerUping Sequence'?: string;
  /** Editor property `InstantPowerUping Sound`. */
  'InstantPowerUping Sound'?: string;
  /** Editor property `Is Gold`. */
  'Is Gold'?: number;
  /** Editor property `Is Space Goal`. */
  'Is Space Goal'?: number;
  /** Editor property `Left Arm Offset`. */
  'Left Arm Offset'?: number[];
  /** Editor property `Lines Per Arm`. */
  'Lines Per Arm'?: number;
  /** Editor property `Magnetic Group Name`. */
  'Magnetic Group Name'?: string;
  /** Editor property `Match Made Delay For Effect`. */
  'Match Made Delay For Effect'?: number;
  /** Editor property `Match Made Sequence`. */
  'Match Made Sequence'?: string;
  /** Editor property `Match Made Sound Index`. */
  'Match Made Sound Index'?: string;
  /** Editor property `Max Distance For Lines`. */
  'Max Distance For Lines'?: number;
  /** Editor property `Max Seconds To Spawn`. */
  'Max Seconds To Spawn'?: number;
  /** Editor property `Max Spaceships To Spawn Per Level`. */
  'Max Spaceships To Spawn Per Level'?: number;
  /** Editor property `Max Y Spawn Position`. */
  'Max Y Spawn Position'?: number;
  /** Editor property `Min Seconds To Spawn`. */
  'Min Seconds To Spawn'?: number;
  /** Editor property `Min Y Spawn Position`. */
  'Min Y Spawn Position'?: number;
  /** Editor property `Move Direction`. */
  'Move Direction'?: string;
  /** Editor property `Movement`. */
  Movement?: number[];
  /** Editor property `Moving Particle Gen`. */
  'Moving Particle Gen'?: string;
  /** Editor property `Moving Sequence`. */
  'Moving Sequence'?: string;
  /** Editor property `Multiplier`. */
  Multiplier?: number;
  /** Editor property `Name`. */
  Name?: string;
  /** Editor property `Non-Destructive Sequence`. */
  'Non-Destructive Sequence'?: string;
  /** Editor property `Nudge Sound`. */
  'Nudge Sound'?: string;
  /** Editor property `Number of Balls to Generate`. */
  'Number of Balls to Generate'?: number;
  /** Editor property `On Screen Sound Index`. */
  'On Screen Sound Index'?: string;
  /** Editor property `Overlay Sequence`. */
  'Overlay Sequence'?: string;
  /** Editor property `Particle Gen To Give To Ball`. */
  'Particle Gen To Give To Ball'?: string;
  /** Editor property `Particle Generator`. */
  'Particle Generator'?: string;
  /** Editor property `Particle Generator Radius`. */
  'Particle Generator Radius'?: number;
  /** Editor property `Percent To Spawn Bombing Ship`. */
  'Percent To Spawn Bombing Ship'?: number;
  /** Editor property `Pickup Particle Gen`. */
  'Pickup Particle Gen'?: string;
  /** Editor property `Pickup Seq`. */
  'Pickup Seq'?: string;
  /** Editor property `Pickup Sound`. */
  'Pickup Sound'?: string;
  /** Editor property `Plug Ins List`. */
  'Plug Ins List'?: ReflexiveValue;
  /** Editor property `Poison Bricks Offset`. */
  'Poison Bricks Offset'?: number[];
  /** Editor property `Poison Bricks Rect Height`. */
  'Poison Bricks Rect Height'?: number;
  /** Editor property `Poison Bricks Rect Width`. */
  'Poison Bricks Rect Width'?: number;
  /** Editor property `Poisonous Spaceship To Spawn`. */
  'Poisonous Spaceship To Spawn'?: ReflexiveObject;
  /** Editor property `Primary Sequence`. */
  'Primary Sequence'?: string;
  /** Editor property `Received Extra Life Sound`. */
  'Received Extra Life Sound'?: string;
  /** Editor property `Redeem Coins Count Down Sound`. */
  'Redeem Coins Count Down Sound'?: string;
  /** Editor property `Remove Poison Particle Gen`. */
  'Remove Poison Particle Gen'?: string;
  /** Editor property `Remove Poisons Sound`. */
  'Remove Poisons Sound'?: string;
  /** Editor property `Repelling Sequence`. */
  'Repelling Sequence'?: string;
  /** Editor property `Right Arm Offset`. */
  'Right Arm Offset'?: number[];
  /** Editor property `Roll Direction`. */
  'Roll Direction'?: number;
  /** Editor property `Score`. */
  Score?: number;
  /** Editor property `Shots Should Pass Through`. */
  'Shots Should Pass Through'?: number;
  /** Editor property `Shove Bricks (Not Destroy)`. */
  'Shove Bricks (Not Destroy)'?: number;
  /** Editor property `Show Posion Bricks Rect`. */
  'Show Posion Bricks Rect'?: number;
  /** Editor property `Shutdown Delay`. */
  'Shutdown Delay'?: number;
  /** Editor property `Small Ball Did Partial Damage Sound`. */
  'Small Ball Did Partial Damage Sound'?: string;
  /** Editor property `Sound`. */
  Sound?: string;
  /** Editor property `Speed To Move When Shot Hits`. */
  'Speed To Move When Shot Hits'?: number;
  /** Editor property `Speed To Push Away From Wall`. */
  'Speed To Push Away From Wall'?: number;
  /** Editor property `Start Attracting Sound`. */
  'Start Attracting Sound'?: string;
  /** Editor property `Start Move Sound`. */
  'Start Move Sound'?: string;
  /** Editor property `Start Repelling Sound`. */
  'Start Repelling Sound'?: string;
  /** Editor property `Switching Sequence`. */
  'Switching Sequence'?: string;
  /** Editor property `Switching Sound`. */
  'Switching Sound'?: string;
  /** Editor property `Teleport Particle Gen`. */
  'Teleport Particle Gen'?: string;
  /** Editor property `Teleport Sound`. */
  'Teleport Sound'?: string;
  /** Editor property `Teleporter Group Name`. */
  'Teleporter Group Name'?: string;
  /** Editor property `Time Between Bonus Coin Count Up`. */
  'Time Between Bonus Coin Count Up'?: number;
  /** Editor property `Time Between Redeem Coins Count Down`. */
  'Time Between Redeem Coins Count Down'?: number;
  /** Editor property `Top`. */
  Top?: string;
  /** Editor property `Touch Brick Line Color`. */
  'Touch Brick Line Color'?: number[];
  /** Editor property `Type`. */
  Type?: string;
  /** Editor property `Unlock Overlay Sequence`. */
  'Unlock Overlay Sequence'?: string;
  /** Editor property `Unlock Sound Index`. */
  'Unlock Sound Index'?: string;
  /** Editor property `X Radius`. */
  'X Radius'?: number;
  /** Editor property `Y Radius`. */
  'Y Radius'?: number;
}
