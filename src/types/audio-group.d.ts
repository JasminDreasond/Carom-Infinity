/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Audio.txt` sound group (every `.Audio.txt` under
 * `Resources/Mascot/Sound Groups`).
 *
 * A group plays a random sound from a list, so it is mostly a wrapper around
 * the `Audio Set` array. The raw Reflexive tree is kept verbatim (key order
 * included); only numeric values are converted.
 */
interface AudioGroup extends ReflexiveObject {
  /** Class of the document (`CAudioSound`, `CAudioShuffledFromSet`, ...). */
  __class__?: string;
  /** Sound played when the group is triggered. */
  Sound?: string;
  /** Index of the next group to play, or `-1` to stop. */
  'Next Set Index'?: number;
  /** Weighted list of sounds the group can play. */
  'Audio Set'?: ReflexiveObject & {
    /** Serializer list marker. */
    __class__?: 'Array' | string;
    /** Number of entries. */
    'Item Count'?: number;
    /** One sound path, or many. */
    Audio?: string | string[];
  };
  /** Alternative list used by `CAudioRandomVolume`. */
  'Random List'?: ReflexiveObject & {
    /** One sound path, or many. */
    Audio?: string | string[];
  };
}
