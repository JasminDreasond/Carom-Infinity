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
}
