/// <reference path="./reflexive.d.ts" />

/**
 * One `CParticleDefinition` of a `.ParticleSystem.txt`.
 */
interface ParticleDefinition {
  /** Class of the entry; always `CParticleDefinition`. */
  __class__?: 'CParticleDefinition' | string;
  /** Seconds the particle lives. */
  'Time To Live'?: number;
  /** Sprite sequence drawn by the particle. */
  Sequence?: string;
  /** Blend mode used to draw the particle. */
  'Draw Blend Mode'?: string;
  /** Gravity, in pixels per second squared. */
  Gravity?: number;
  /** Scale curve. */
  Scales?: ReflexiveObject & { Scale?: number | number[] };
  /** Colour curve, as RGB triples. */
  Colors?: ReflexiveObject & { Color?: number[] | number[][] };
  /** Alpha curve. */
  Alphas?: ReflexiveObject & { Alpha?: number | number[] };
  /** Speed multiplier curve. */
  'Speed Multipliers'?: ReflexiveObject & {
    'Speed Multiplier'?: number | number[];
  };
  /** Angle curve. */
  Angles?: ReflexiveObject & { Angle?: number | number[] };
  /** How the initial direction is chosen. */
  'Initial Direction'?: string;
  /** How the direction changes over time. */
  'Direction Over Time'?: string;
  /** `1` when the particle turns with its movement angle. */
  'Change Move Direction With Angle'?: number;
}

/**
 * A parsed `.ParticleSystem.txt` definition (every `.ParticleSystem.txt` under
 * `Resources/Effects`).
 *
 * Unlike a {@link ParticleGenerator}, which only describes the emission, a
 * particle system also owns the look of every particle over its lifetime. The
 * raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ParticleSystem extends ReflexiveObject {
  /** Class of the document; always `CParticleSystem`. */
  __class__?: 'CParticleSystem' | string;
  /** How many particles are generated each second. */
  'Generate Counts'?: ReflexiveObject & {
    /** Number of particles to generate each second. */
    'Generate Count'?: number | number[];
  };
  /** How long the emitter runs, in seconds. */
  'How Long To Generate'?: number;
  /** Base particle speed, in pixels per second. */
  Speed?: number;
  /** Random speed range, in percent. */
  'Speed Range'?: number;
  /** Minimum emission angle, in degrees. */
  'Angle Range Minimum'?: number;
  /** Maximum emission angle, in degrees. */
  'Angle Range Maximum'?: number;
  /** Offset applied to the emission angle, in degrees. */
  'Emitter Angle Offset'?: number;
  /** Draw order of the system. */
  'Draw Order'?: string;
  /** How the particles are emitted. */
  'Emit From'?: string;
  /** Trace time of the emitter. */
  'Time To Trace'?: number;
  /** Flat `[x, y, ...]` polygon the emitter fills. */
  'Emitter Polygon'?: number[];
  /** Per-particle appearance and physics. */
  'Particle Definitions'?: ReflexiveObject & {
    /** One definition, or many. */
    'Particle Definition'?: ParticleDefinition | ParticleDefinition[];
  };
}
