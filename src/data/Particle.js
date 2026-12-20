import { Random } from '#data/Random.js';

/**
 * The particle effects of a level.
 *
 * A `.PGen` file is a `CParticleGeneratorInfo`: how many particles to spawn,
 * how fast, how wide the cone is, and a weighted list of sprites to pick from.
 * A level only ever *names* a generator (`Effects/Particle Generators/...`), so
 * this class is what turns that name into something a caller can draw.
 *
 * ```js
 * const generator = ParticleGenerator.from(pgen, 'poisonShipParticle');
 * generator.spawn(random); // [{ image, velocity, angle, fade }]
 * ```
 *
 * The eight classes the game has — `CParticleGeneratorInfo`, `CParticleType`,
 * `CParticle`, `CParticleDefinition`, `CParticleSystem`, `CSmokeGenerator`,
 * `CSmokeGeneratorAI` and `CSmokeGeneratorCollection` — are one file format and
 * one idea, so they live in one module.
 *
 * @module game/Particle
 */

/**
 * One sprite a generator can emit.
 *
 * @typedef {object} ParticleType
 * @property {string} image Path below `Resources/`, or `!None`.
 * @property {number} weight Relative chance of being picked.
 */

/**
 * A particle the generator produced.
 *
 * @typedef {object} Particle
 * @property {string} image Sprite to draw.
 * @property {number} velocity Pixels per second.
 * @property {number} angle Degrees, `0` being up.
 * @property {number} fade Fraction of the lifetime spent fading out.
 */

/**
 * A `.PGen` file.
 */
export class ParticleGenerator {
  /**
   * @param {Record<string, any>} [raw] Parsed `CParticleGeneratorInfo` node.
   * @param {string} [name] Name the level uses to reference it.
   */
  constructor(raw = {}, name = '') {
    /** Parsed node. */
    this.raw = raw;
    /** Name the level uses to reference it. */
    this.name = name;
  }

  /**
   * Reads a generator.
   *
   * @param {unknown} raw Parsed `CParticleGeneratorInfo` node.
   * @param {string} [name] Name the level uses to reference it.
   * @returns {ParticleGenerator} The generator.
   */
  static from(raw, name = '') {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new ParticleGenerator({}, name);
    }

    return new ParticleGenerator(/** @type {Record<string, any>} */ (raw), name);
  }

  /**
   * How many particles one burst spawns.
   *
   * @returns {number} The count.
   */
  get count() {
    return Number(this.raw.Particles ?? 0);
  }

  /**
   * Speed of a particle, in pixels per second.
   *
   * @returns {number} The speed.
   */
  get velocity() {
    return Number(this.raw.Velocity ?? 0);
  }

  /**
   * Width of the cone the particles are spawned in, in radians.
   *
   * @returns {number} The angle.
   */
  get coneAngle() {
    return Number(this.raw['Cone Angle'] ?? 0);
  }

  /**
   * Fraction of the lifetime a particle spends fading out.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get fade() {
    return Number(this.raw['Fraction Of Life Spent Fading Out'] ?? 0);
  }

  /**
   * The sprites the generator picks from.
   *
   * The `.PGen` format pads the list to a fixed length with `!None` entries, so
   * they are filtered out here instead of by every caller.
   *
   * @returns {ParticleType[]} The sprites, in file order.
   */
  get types() {
    const list = this.raw['Particle Types']?.['Array Item'];
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list])
      .map((item) => ({
        image: String(item?.['Particle Type'] ?? ''),
        weight: Number(item?.Weight ?? 0),
      }))
      .filter((item) => item.image.length > 0 && item.image !== '!None');
  }

  /**
   * Whether the generator draws nothing.
   *
   * @returns {boolean} `true` when there is no sprite to draw.
   */
  get isEmpty() {
    return this.types.length === 0 || this.count <= 0;
  }

  /**
   * Spawns one burst.
   *
   * The cone is centred on the direction the caller passes in, which is how the
   * game reuses one generator for every direction a brick can face.
   *
   * @param {Random} random Generator to draw from.
   * @param {number} [direction] Degrees the cone points at.
   * @returns {Particle[]} The particles to draw.
   */
  spawn(random, direction = 0) {
    const types = this.types;
    if (types.length === 0) return [];

    const particles = [];
    const half = (this.coneAngle * 180) / Math.PI / 2;

    for (let index = 0; index < this.count; index += 1) {
      const type = random.weighted(types, (candidate) => candidate.weight);
      if (type === undefined) break;

      particles.push({
        image: type.image,
        velocity: this.velocity,
        angle: direction + random.float(-half, half),
        fade: this.fade,
      });
    }

    return particles;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ParticleGenerator(${this.name || '?'}, ${this.count}x${this.types.length})`;
  }
}

/**
 * The particle generators a round references.
 *
 * A level names its generators by path; this is the lookup, so a caller does
 * not have to know that the file lives under `Effects/Particle Generators/`.
 */
export class ParticleSystem {
  /**
   * @param {Iterable<ParticleGenerator>} [generators] Generators to start with.
   */
  constructor(generators = []) {
    /** Generators, keyed by the name a level uses. */
    this.generators = new Map();

    for (const generator of generators) this.add(generator);
  }

  /**
   * Registers a generator.
   *
   * @param {ParticleGenerator} generator Generator to add.
   * @returns {this} The system, for chaining.
   */
  add(generator) {
    this.generators.set(generator.name, generator);

    return this;
  }

  /**
   * Reads a generator by name.
   *
   * @param {string} name Name the level uses.
   * @returns {ParticleGenerator | undefined} The generator, when it exists.
   */
  get(name) {
    return this.generators.get(name);
  }

  /**
   * How many generators the system holds.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.generators.size;
  }

  /**
   * Spawns one burst from a named generator.
   *
   * @param {string} name Name the level uses.
   * @param {Random} random Generator to draw from.
   * @param {number} [direction] Degrees the cone points at.
   * @returns {Particle[]} The particles to draw, empty when the name is unknown.
   */
  spawn(name, random, direction = 0) {
    return this.get(name)?.spawn(random, direction) ?? [];
  }
}
