/// <reference path="./reflexive.d.ts" />

/**
 * One `CParticleType` entry of a `.PGen` file.
 */
interface ParticleType {
  /** Class of the entry; always `CParticleType`. */
  __class__?: 'CParticleType' | string;
  /** Sprite sequence below `Resources/`, or `!None`. */
  'Particle Type'?: string;
  /** Relative weight used when the generator picks a sprite. */
  Weight?: number;
}

/**
 * A parsed `.PGen` particle generator (every `.PGen` file under
 * `Resources/Effects/Particle Generators`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ParticleGenerator extends ReflexiveObject {
  /** Class of the document; always `CParticleGeneratorInfo`. */
  __class__?: 'CParticleGeneratorInfo' | string;
  /** Number of particles spawned per burst. */
  Particles?: number;
  /** Initial particle velocity, in pixels per second. */
  Velocity?: number;
  /** Width of the emission cone, in radians. */
  'Cone Angle'?: number;
  /** Fraction of the particle lifetime spent fading out. */
  'Fraction Of Life Spent Fading Out'?: number;
  /** Weighted list of particle types the generator can spawn. */
  'Particle Types'?: ReflexiveObject & {
    /** Serializer list marker. */
    __class__?: 'Array' | string;
    /** Declared number of entries; may be `0`. */
    'Array Count'?: number;
    /** One entry, or many, of the sprite list. */
    'Array Item'?: ParticleType | ParticleType[];
  };
}
