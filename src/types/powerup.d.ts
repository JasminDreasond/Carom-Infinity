/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.PowerUp` definition (every `.PowerUp` file under
 * `Resources/Power Ups`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted. The class vocabulary and property names mirror
 * `CPowerUpBase` and its subclasses; every field is optional because each
 * subclass only writes what it overrides.
 */
interface PowerUp extends ReflexiveObject {
  /** Class of the power-up, e.g. `CPowerUpAddPlugInToBall`. */
  __class__?: string;
  /** Display name shown by the HUD. */
  Name?: string;
  /** Name shown instead of the generic one when the ship has the power-up. */
  'Specialty Name'?: string;
  /** Blurb shown in the HUD. */
  Description?: string;
  /** `1` when the power-up can break an obstacle brick. */
  'Is A Level Breaker'?: number;
  /** Force feedback effect played when the power-up is collected. */
  'Force Feedback Effect Name'?: string;
  /** Sequence drawn for the power-up icon. */
  'Primary Sequence'?: string;
  /** Sound played when the power-up is collected. */
  'Activation Sound'?: string;
  /** `1` when the HUD calls the power-up in. */
  'Call a Power-up in HUD'?: number;
  /** Tutorial page the power-up points at, or `!None`. */
  Tutorial?: string;
  /** `Good Effect`, `Bad Effect` or `Neutral Effect`. */
  'Karma Type'?: string;
  /** Points the player scores for picking it up. */
  'Collection Score'?: number;
  /** Speed at which the power-up falls. */
  'Drop Speed'?: number;
  /** Cheat code that grants the power-up. */
  'Cheat Code'?: string;
  /** Relative chance of being drawn. */
  'Occurrence Frequency Weighting'?: number;
  /** `CBallPlugIn*` attached to every ball. */
  'Plug-In to add to balls'?: ReflexiveObject | string;
  /** Second ball plug-in slot (charged / detonated shots). */
  'Ball Plug-In'?: ReflexiveObject | string;
  /** Legacy spelling used by `CPowerUpProbe`. */
  'Ball Plug In'?: ReflexiveObject | string;
  /** `CAccessory*` mounted on the ship. */
  'Ship Accessory'?: ReflexiveObject | string;
  /** `CShot*` fired by the power-up, when it is not on the accessory. */
  'Shot Type'?: ReflexiveObject | string;
  /** Brick the power-up spawns, when it spawns one. */
  'Brick to Spawn'?: ReflexiveObject | string;
  /** `1` when the power-up sticks to the shield. */
  'Attach To Shield'?: number;
  /** Delay before another power-up can be awarded. */
  'Award Powerups Delay'?: number;
  /** Delay between each awarded power-up. */
  'Delay Between Each Powerup Awarded'?: number;
  /** Overlay drawn on the ship while the power-up is active. */
  'Ship Overlay Sequence'?: string;
  /** Offset of the ship overlay. */
  'Ship Overlay Position'?: number[];
  /** Extra offset of the ship overlay. */
  'Ship Overlay Offset'?: number[];
  /** Sound played when a dropped power-up is lost. */
  'Dropped Sound'?: string;
  /** Particle generator played when the power-up is destroyed by the ball. */
  'Destroyed By Ball Particle Gen'?: string;
  /** Sound played when the power-up is destroyed by the ball. */
  'Destroyed By Ball Sound'?: string;
  /** Score awarded when the power-up is destroyed by the ball. */
  'Destroyed By Ball score'?: number;
  /** Floating text shown when the power-up is destroyed by the ball. */
  'Destroyed By Ball String'?: string;
  /** Particle generator played when the ship explodes. */
  'Ship Explode Particle Gen'?: string;
  /** Sequence played when the ship explodes. */
  'Ship Explode Sequence'?: string;
  /** Speed of the beams of `CPowerUpNuclearBeam`. */
  'Beam Spread Velocity'?: number;
  /** Sequence played when the freeze breaks. */
  'Break Freeze Sequence'?: string;
  /** Sound played when the freeze breaks. */
  'Break Freeze Sound Index'?: string;
  /** Overlay drawn on the ship while charging a ball. */
  'Charger Overlay For Ship'?: string;
  /** Colour of the charging effect. */
  'Charging Effect Color'?: number[];
  /** Length of the charging effect. */
  'Charging Effect Length'?: number;
  /** Number of lines of the charging effect. */
  'Charging Effect Lines'?: number;
  /** Colour of the nuclear beam flash. */
  'Flash Color'?: number[];
  /** Points awarded for surviving a freeze. */
  'Freeze Bonus Points'?: number;
  /** Sound played when the freeze bonus is awarded. */
  'Freeze Bonus Awarded Sound Index'?: string;
  /** Offset of the freeze bonus floating text. */
  'Freeze Bonus Floating Text Offset'?: number[];
  /** Floating text shown when the freeze bonus is awarded. */
  'Freeze Bonus Floating Text String'?: string;
  /** Meg-O-Vision string shown when the freeze bonus is awarded. */
  'Freeze Bonus Meg O Vision String'?: string;
  /** Sequence of the large ship overlay. */
  'Large Ship Overlay Sequence'?: string;
  /** Sound played when the nuclear beam is launched. */
  'Launch Sound Index'?: string;
  /** Left beam sequence of `CPowerUpNuclearBeam`. */
  'Left Nuclear Beam Sequence'?: string;
  /** Maximum angle of a split-ball burst. */
  'New Angle Range'?: number;
  /** Number of balls in a split-ball burst. */
  'New Ball Count'?: number;
  /** Maximum position offset of a split-ball burst. */
  'New Position Range'?: number;
  /** New speed applied by `CPowerUpFast`/`CPowerUpSlow`. */
  'New Speed'?: number;
  /** Y offset of the nuclear beam. */
  'Nuclear Beam Y Offset'?: number;
  /** Overlap distance of the nuclear beam. */
  'Overlap Distance'?: number;
  /** Fade-out fraction of the power-up image. */
  'Powerup Image Fade Out Fraction'?: number;
  /** Lifetime of the power-up image. */
  'Powerup Image Seconds To Live'?: number;
  /** Velocity of the power-up image. */
  'Powerup Image Velocity'?: number;
  /** Y offset of the power-up image. */
  'Powerup Image Y Offset'?: number;
  /** Sequence of the probe launcher. */
  'Probe Launcher Sequence'?: string;
  /** Sound played when the probe reloads. */
  'Probe Reload Sound Index'?: string;
  /** Right beam sequence of `CPowerUpNuclearBeam`. */
  'Right Nuclear Beam Sequence'?: string;
  /** Seconds the nuclear beam takes to fade out. */
  'Seconds To Fade Out'?: number;
  /** Seconds the nuclear beam flash lasts. */
  'Seconds To Flash Beam'?: number;
  /** Seconds the ship stays frozen. */
  'Seconds To Freeze'?: number;
  /** Seconds the nuclear beam is shown. */
  'Seconds To Show Beam'?: number;
  /** Offset of the ship overlay. */
  'Ship Offset'?: number[];
  /** Delay before the nuclear beam fires. */
  'Shot Delay'?: number;
  /** Sequence of the small ship overlay. */
  'Small Ship Overlay Sequence'?: string;
  /** Sequence played when a split ball is triggered. */
  'Split Triggered Sequence'?: string;
}
