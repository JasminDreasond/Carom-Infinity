/// <reference path="./reflexive.d.ts" />

/**
 * A single line of the `Credits.txt` script.
 *
 * `frame` lines point at a texture (`FRAME: name`), `text` lines are shown as
 * they are. Comments (`//`) and blank lines are dropped by the parser.
 */
interface CreditLine {
  /** Kind of line: a texture reference or a plain text line. */
  type: 'frame' | 'text';
  /** Texture name (`frame`) or the text to display (`text`). */
  value: string;
}

/**
 * The manifest produced by the `misc` builder.
 *
 * Each key is only present when the source file exists, so both are optional.
 * The builder writes one file per key (`misc/credits.txt.json`,
 * `misc/affiliate.txt.json`), never the object as a whole.
 */
interface MiscManifest {
  /** `Credits.txt`, one entry per non-comment line. */
  credits?: CreditLine[];
  /** `Affiliate.txt`, kept as the raw Reflexive tree. */
  affiliate?: ReflexiveObject;
}
