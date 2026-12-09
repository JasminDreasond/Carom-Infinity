/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.PGen` particle generator (every `.PGen` file under
 * `Resources/Effects/Particle Generators`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ParticleGenerator extends ReflexiveObject {
  /** Number of particles spawned per burst. */
  Particles?: number;
  /** Initial particle velocity, in pixels per second. */
  Velocity?: number;
  /** Width of the emission cone, in radians. */
  'Cone Angle'?: number;
  /** Fraction of the particle lifetime spent fading out. */
  'Fraction Of Life Spent Fading Out'?: number;
  /** Weighted list of particle types the generator can spawn. */
  'Particle Types'?: ReflexiveObject;
}
