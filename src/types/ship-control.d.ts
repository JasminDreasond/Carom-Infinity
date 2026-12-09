/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.ShipControlMethod.txt` definition (every
 * `.ShipControlMethod.txt` under `Resources/ShipControlStyleSheets`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ShipControl extends ReflexiveObject {
  /** Description shown in the controls menu. */
  Description?: string;
  /** One entry per control scheme. */
  'Controls List'?: ReflexiveObject;
}
