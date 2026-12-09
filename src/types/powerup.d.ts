/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.PowerUp` definition (every `.PowerUp` file under
 * `Resources/Power Ups`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted. A power-up is mostly a bag of optional plug-ins, so
 * every field is optional.
 */
interface PowerUp extends ReflexiveObject {
  /** Sound played when the power-up is collected. */
  'Activation Sound'?: string;
  /** `1` when the power-up sticks to the shield. */
  'Attach To Shield'?: number;
  /** Delay before another power-up can be awarded. */
  'Award Powerups Delay'?: number;
  /** Ball behaviour granted while the power-up is active. */
  'Ball Plug In'?: ReflexiveObject;
  /** Second ball plug-in slot (charged / detonated shots). */
  'Ball Plug-In'?: ReflexiveObject;
  /** Paddle behaviour granted while the power-up is active. */
  'Paddle Plug In'?: ReflexiveObject;
  /** `1` when the power-up is a one-shot. */
  'Is One Shot'?: number;
  /** Display name shown by the HUD. */
  'Display Name'?: string;
  /** Sequence drawn for the power-up icon. */
  Sequence?: string;
}
