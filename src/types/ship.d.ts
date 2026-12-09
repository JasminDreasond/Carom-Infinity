/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.PlayerShipStyleSheet.txt` definition (every
 * `.PlayerShipStyleSheet.txt` under `Resources/Player Ship/Selectable Player Ships`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface Ship extends ReflexiveObject {
  /** Sequence drawn for the ship. */
  'Ship Sequence'?: string;
  /** `1` when the ship uses the larger engine sprite. */
  'Ship Has Larger Engines'?: number;
  /** Description shown in the ship picker. */
  'Ship Specialty Description'?: string;
  /** Power-ups the ship starts with, in slot order. */
  'Ship Specialty Power-Ups'?: ReflexiveObject;
}
