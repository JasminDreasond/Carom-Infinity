/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.ShipControlMethod.txt` definition (every
 * `.ShipControlMethod.txt` under `Resources/ShipControlStyleSheets`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ShipControl extends ReflexiveObject {
  /** Class of the document, e.g. `CXboxControlModular`. */
  __class__?: string;
  /** Description shown in the controls menu. */
  Description?: string;
  /** One entry per control module. */
  'Controls List'?: ReflexiveObject & {
    /** Serializer list marker. */
    __class__?: 'Array' | string;
    /** One control module, or many. */
    Controls?: ReflexiveObject | ReflexiveObject[];
  };
}
