/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.foo` frame overlay (every `.foo` file under `Resources`).
 *
 * Despite the extension these are the UI screens: the main menu, the trophy
 * room, the level select, ... The raw Reflexive tree is kept verbatim (key
 * order included); only numeric values are converted.
 */
interface FrameOverlay extends ReflexiveObject {
  /** Sequence drawn behind the overlay. */
  'Frame To Preview On'?: string;
  /** Font used by every text overlay of the screen. */
  'Text Font'?: string;
  /** One entry per text field drawn on the screen. */
  'Text Overlays'?: ReflexiveObject;
}
