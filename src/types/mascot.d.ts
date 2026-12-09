/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Animation.txt` mascot animation (every `.Animation.txt` under
 * `Resources/Mascot`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface MascotAnimation extends ReflexiveObject {
  /** Sequence drawn while the mascot is idle. */
  'Main Sequence'?: string;
  /** Sequence drawn behind the mascot. */
  'Background Sequence'?: string;
  /** Sequence used for the mascot shadow. */
  'Shadow Sequence'?: string;
  /** Sound played with the animation. */
  Sound?: string;
  /** List of animations the mascot can play. */
  Animations?: ReflexiveObject;
  /** Delay before the mascot fidgets, in seconds. */
  'Fidget Delay'?: number;
  /** Random variation applied to {@link FidgetDelay}. */
  'Fidget Delay Plus Or Minus'?: number;
  /** Fraction into the animation the mascot starts at. */
  'Initial Fraction Into Animation'?: number;
  /** Maximum angle the mascot tracks the ball at, in radians. */
  'Max Ball Tracking Angle'?: number;
  /** Minimum angle the mascot tracks the ball at, in radians. */
  'Min Ball Tracking Angle'?: number;
  /** Maximum number of loops per second. */
  'Max Loops Per Second'?: number;
}
