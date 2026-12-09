/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.ParticleSystem.txt` definition (every `.ParticleSystem.txt` under
 * `Resources/Effects`).
 *
 * Unlike a {@link ParticleGenerator}, which only describes the emission, a
 * particle system also owns the look of every particle over its lifetime. The
 * raw Reflexive tree is kept verbatim (key order included); only numeric values
 * are converted.
 */
interface ParticleSystem extends ReflexiveObject {
  /** Maximum emission angle, in radians. */
  'Angle Range Maximum'?: number;
  /** Minimum emission angle, in radians. */
  'Angle Range Minimum'?: number;
  /** Layer the particles are drawn on. */
  'Draw Order'?: string;
  /** Shape the particles are emitted from. */
  'Emit From'?: string;
  /** Offset applied to the emission angle, in radians. */
  'Emitter Angle Offset'?: number;
  /** Polygon the particles are emitted from, as `[x, y]` pairs. */
  'Emitter Polygon'?: number[];
  /** How many particles are emitted per burst. */
  'Generate Counts'?: ReflexiveObject;
  /** How long the emitter runs, in seconds. */
  'How Long To Generate'?: number;
  /** Per-particle appearance and physics. */
  'Particle Definitions'?: ReflexiveObject;
}
