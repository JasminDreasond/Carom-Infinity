/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Tutorial.txt` definition (every `.Tutorial.txt` under
 * `Resources/Rounds`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface Tutorial extends ReflexiveObject {
  /** Title shown above the tutorial text. */
  'Title Text'?: string;
  /** Body of the tutorial (a string or a block with the raw text). */
  Text?: string | ReflexiveObject;
  /** Image drawn next to the text. */
  Art?: string;
  /** Overlay options applied while the tutorial is visible. */
  'Frame Overlay Options'?: string;
}
