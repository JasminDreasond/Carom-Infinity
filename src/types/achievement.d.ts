/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Achievement.txt` definition (every `.Achievement.txt` under
 * `Resources/Achievements`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface Achievement extends ReflexiveObject {
  /** Name shown in the achievement list. */
  'Display Name'?: string;
  /** Description shown before the achievement is earned. */
  Description?: string;
  /** Description shown once the achievement is earned. */
  'Just Earned Description'?: string;
  /** `1` when the achievement can be clicked in the trophy room. */
  'Is Clickable When Earned'?: number;
  /** Sequence drawn for the earned achievement. */
  'Earned Image'?: string;
  /** Sequence drawn while the achievement is locked. */
  'Un-Earned Image'?: string;
  /** Sequence drawn when the achievement is hovered. */
  'Hover Sequence'?: string;
  /** Xbox 360 achievement id (`0` when unused). */
  '360 Achievement ID'?: number;
}
