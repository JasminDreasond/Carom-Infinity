/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.GameType.txt` definition (every `.GameType.txt` under
 * `Resources/GameTypes`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface GameType extends ReflexiveObject {
  /** Name shown in the game-type picker. */
  'Display Name'?: string;
  /** Description shown in the game-type picker. */
  Description?: string;
  /** Maximum number of local players. */
  'Maximum Players'?: number;
  /** `1` when every player gets their own ball. */
  'Each Player Has Own Ball'?: number;
  /** `1` when every player keeps their own score. */
  'Each Player Has Own Score'?: number;
  /** `1` when locked levels and early planets are playable. */
  'Allowed To Play Locked Levels And Early Planets'?: number;
  /** `1` when the player respawns after a bomb hit. */
  'Allowed To Respawn From Bomb Hit'?: number;
  /** `1` when the player can unlock levels out of order. */
  'Allowed To Unlock Levels'?: number;
  /** `1` when gold rings are disabled. */
  'Disable Gold Rings'?: number;
  /** Cursor sequence used by the game type. */
  Cursor?: string;
  /** Sequence drawn over the ball. */
  'Ball Overlay Sequence'?: string;
  /** Sound played when the gun fires. */
  'Shot Sound'?: string;
  /** Sound played when the big gun fires. */
  'Big Gun Shot Sound'?: string;
  /** Sound played when the stinger missile fires. */
  'Stinger Missile Shot Sound'?: string;
  /** Sequence drawn for the laser shot. */
  'Laser Shot Sequence'?: string;
  /** Seconds between two shots. */
  'Seconds Between Shots'?: number;
  /** Speed of the shot, in pixels per second. */
  'Shot Speed'?: number;
  /** Spread angle of a multi-shot, in radians. */
  'Spread Angle'?: number;
}
