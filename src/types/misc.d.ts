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
