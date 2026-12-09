/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Background` definition (every `.Background` file under
 * `Resources/Environments`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted, so `Shadow Offset` stays a `number[]` while
 * `Background Image` stays a `string`.
 */
interface Background extends ReflexiveObject {
  /** Path of the background texture, relative to `Resources/`. */
  'Background Image'?: string;
  /** Number of parallax sprites drawn behind the playfield. */
  'Background Sprites'?: number;
  /** `1` when the bricks cast a shadow. */
  'Draw Shadows'?: number;
  /** `1` when the shadow is drawn even over a flat colour. */
  'Draw Shadows If Background Is Colored'?: number;
  /** Brick layout reused by every level of the environment. */
  'Every Level Brick'?: ReflexiveObject;
  /** Sequence shown while the level is loading. */
  'Example Brick Sequence'?: string;
  /** Foreground texture drawn in front of the playfield. */
  'Foreground Image'?: string;
  /** Second foreground layer (scrolling at a different speed). */
  'Foreground Image2'?: string;
  /** Number of parallax sprites drawn in front of the playfield. */
  'Foreground Sprites'?: number;
  /** Midground texture, between the background and the playfield. */
  'Midground Image'?: string;
  /** Number of parallax sprites drawn in the midground. */
  'Midground Sprites'?: number;
  /** Ambient / med / full-mix tracks and their cross-fade delay. */
  'Music Tracks'?: ReflexiveObject;
  /** `1` when the playfield is drawn on top of the background. */
  Playfield?: number;
  /** `[x, y]` offset applied to the brick shadow. */
  'Shadow Offset'?: number[];
  /** `1` when the scoreboard is visible in this environment. */
  'Show Scoreboard'?: number;
  /** Particle emitters that decorate the environment. */
  'Sprite Generators'?: ReflexiveObject;
}
