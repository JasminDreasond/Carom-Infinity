import { Random } from '#data/Random.js';

/**
 * The particle effects of a level.
 *
 * A `.PGen` file is a `CParticleGeneratorInfo`: how many particles to spawn,
 * how fast, how wide the cone is, and a weighted list of sprites to pick from.
 * A `.ParticleSystem.txt` file is a `CParticleSystem`: the full emitter and
 * the `CParticleDefinition` list that describes each particle over its life.
 * A level only ever *names* a generator (`Effects/Particle Generators/...`),
 * so this class is what turns that name into something a caller can draw.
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
 * Reads the items of a Reflexive array, whether it has one entry or many.
 *
 * @param {unknown} value Raw array node.
 * @param {string} key Property that holds the items.
 * @returns {ReflexiveObject[]} The items, in file order.
 */
function listOf(value, key) {
  if (value === null || typeof value !== 'object') return [];
  if (Array.isArray(value)) return /** @type {ReflexiveObject[]} */ (value);

  const node = /** @type {ReflexiveObject} */ (value);
  const list = node[key] ?? node.Item;

  if (list === undefined || list === null || typeof list !== 'object') return [];

  return /** @type {ReflexiveObject[]} */ (Array.isArray(list) ? list : [list]);
}

/**
 * Flattens a Reflexive list of numbers or RGB triples.
 *
 * @param {unknown} value Raw value.
 * @returns {number[]} The numbers.
 */
function numbersOf(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => (Array.isArray(item) ? item.map(Number) : [Number(item)]));
  }

  return value === undefined || value === null ? [] : [Number(value)];
}

/**
 * Reads a list of numbers from a named Reflexive array.
 *
 * @param {unknown} value Raw array node.
 * @param {string} key Property that holds the numbers.
 * @returns {number[]} The numbers.
 */
function numberList(value, key) {
  if (value === null || typeof value !== 'object') return [];

  return numbersOf(/** @type {ReflexiveObject} */ (value)[key]);
}

/**
 * One `CParticleDefinition` of a `.ParticleSystem.txt`.
 */
export class ParticleDefinition {
  /**
   * @param {ReflexiveObject} [raw] Parsed `CParticleDefinition` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a `CParticleDefinition` node.
   *
   * @param {unknown} raw Parsed node.
   * @returns {ParticleDefinition} The definition.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new ParticleDefinition();
    }

    const candidate = /** @type {ReflexiveObject} */ (raw);
    const node =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    return new ParticleDefinition(node);
  }

  /** @returns {number} Seconds the particle lives. */
  get timeToLive() {
    return Number(this.raw['Time To Live'] ?? 0);
  }

  /** @returns {string} Sprite sequence of the particle. */
  get sequence() {
    return String(this.raw.Sequence ?? '');
  }

  /** @returns {string} `Draw Blend Mode` of the particle. */
  get drawBlendMode() {
    return String(this.raw['Draw Blend Mode'] ?? '');
  }

  /** @returns {number} Gravity, in pixels per second squared. */
  get gravity() {
    return Number(this.raw.Gravity ?? 0);
  }

  /** @returns {number[]} Scale curve. */
  get scales() {
    return numberList(this.raw.Scales, 'Scale');
  }

  /** @returns {number[][]} Colour curve, as RGB triples. */
  get colors() {
    const value = /** @type {ReflexiveObject | undefined} */ (this.raw.Colors)?.Color;

    if (value === undefined) return [];
    if (Array.isArray(value) && value.length > 0 && Array.isArray(value[0])) {
      return /** @type {number[][]} */ (value).map((color) =>
        /** @type {number[]} */ (color).map(Number),
      );
    }

    return Array.isArray(value) ? [value.map(Number)] : [];
  }

  /** @returns {number[]} Alpha curve. */
  get alphas() {
    return numberList(this.raw.Alphas, 'Alpha');
  }

  /** @returns {number[]} Speed multiplier curve. */
  get speedMultipliers() {
    return numberList(this.raw['Speed Multipliers'], 'Speed Multiplier');
  }

  /** @returns {number[]} Angle curve. */
  get angles() {
    return numberList(this.raw.Angles, 'Angle');
  }

  /** @returns {string} `Initial Direction` of the particle. */
  get initialDirection() {
    return String(this.raw['Initial Direction'] ?? '');
  }

  /** @returns {string} `Direction Over Time` of the particle. */
  get directionOverTime() {
    return String(this.raw['Direction Over Time'] ?? '');
  }

  /** @returns {boolean} Whether the particle turns with the movement angle. */
  get changeMoveDirectionWithAngle() {
    return Number(this.raw['Change Move Direction With Angle'] ?? 0) !== 0;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ParticleDefinition(${this.sequence || '?'}, ${this.timeToLive}s)`;
  }
}

/**
 * A `.PGen` file.
 */
export class ParticleGenerator {
  /**
   * @param {ReflexiveObject} [raw] Parsed `CParticleGeneratorInfo` node.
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

    const candidate = /** @type {ReflexiveObject} */ (raw);
    const node =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    return new ParticleGenerator(node, name);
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
   * Declared `Array Count` of `Particle Types`, when the document has one.
   *
   * @returns {number | undefined} The declared count.
   */
  get declaredTypeCount() {
    const value = /** @type {ReflexiveObject | undefined} */ (this.raw['Particle Types'])?.[
      'Array Count'
    ];

    return value === undefined ? undefined : Number(value);
  }

  /**
   * Whether `Array Count` matches the number of `Particle Types` entries.
   *
   * @returns {boolean} `true` when the document is consistent.
   */
  get typeCountMatches() {
    const declared = this.declaredTypeCount;

    return declared === undefined || declared === this.rawTypeCount;
  }

  /**
   * Raw number of `Particle Types` entries, before `!None` filtering.
   *
   * @returns {number} The count.
   */
  get rawTypeCount() {
    return listOf(this.raw['Particle Types'], 'Array Item').length;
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
    return listOf(this.raw['Particle Types'], 'Array Item')
      .map((item) => {
        if (typeof item === 'string') return { image: item, weight: 1 };

        return {
          image: String(item?.['Particle Type'] ?? ''),
          weight: Number(item?.Weight ?? 0),
        };
      })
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
 * It also models a `.ParticleSystem.txt` (`CParticleSystem`) document, since
 * both describe the same particle effects and callers should not have to know
 * which of the two files a level names.
 */
export class ParticleSystem {
  /**
   * @param {Iterable<ParticleGenerator> | ReflexiveObject} [generators]
   *   Generators to start with, or a parsed `CParticleSystem` node.
   */
  constructor(generators = []) {
    /** Generators, keyed by the name a level uses. */
    this.generators = new Map();
    /** Parsed `CParticleSystem` node, when this instance is a document. */
    this.raw = {};

    if (generators !== null && typeof generators === 'object' && !(Symbol.iterator in generators)) {
      const candidate = /** @type {ReflexiveObject} */ (generators);
      this.raw =
        typeof candidate.__class__ !== 'string' &&
        candidate.data !== null &&
        typeof candidate.data === 'object' &&
        !Array.isArray(candidate.data)
          ? candidate.data
          : candidate;
    } else {
      for (const generator of /** @type {Iterable<ParticleGenerator>} */ (generators)) {
        this.add(generator);
      }
    }
  }

  /**
   * Reads a `CParticleSystem` document.
   *
   * @param {unknown} raw Parsed node.
   * @returns {ParticleSystem} The system.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new ParticleSystem();
    }

    return new ParticleSystem(/** @type {ReflexiveObject} */ (raw));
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

  /** @returns {number[]} How many particles each second generates. */
  get generateCounts() {
    return numberList(this.raw['Generate Counts'], 'Generate Count');
  }

  /** @returns {number} How long the emitter runs, in seconds. */
  get howLongToGenerate() {
    return Number(this.raw['How Long To Generate'] ?? 0);
  }

  /** @returns {number} Base speed of the particles. */
  get speed() {
    return Number(this.raw.Speed ?? 0);
  }

  /** @returns {number} Random speed range, in percent. */
  get speedRange() {
    return Number(this.raw['Speed Range'] ?? 0);
  }

  /** @returns {number} Minimum emission angle, in degrees. */
  get angleRangeMinimum() {
    return Number(this.raw['Angle Range Minimum'] ?? 0);
  }

  /** @returns {number} Maximum emission angle, in degrees. */
  get angleRangeMaximum() {
    return Number(this.raw['Angle Range Maximum'] ?? 0);
  }

  /** @returns {number} Offset applied to the emission angle, in degrees. */
  get emitterAngleOffset() {
    return Number(this.raw['Emitter Angle Offset'] ?? 0);
  }

  /** @returns {string} Draw order of the system. */
  get drawOrder() {
    return String(this.raw['Draw Order'] ?? '');
  }

  /** @returns {string} Emit mode of the system. */
  get emitFrom() {
    return String(this.raw['Emit From'] ?? '');
  }

  /** @returns {number} Trace time of the emitter. */
  get timeToTrace() {
    return Number(this.raw['Time To Trace'] ?? 0);
  }

  /** @returns {number[]} Flat `[x, y, ...]` polygon the emitter fills. */
  get emitterPolygon() {
    const value = this.raw['Emitter Polygon'];

    return Array.isArray(value) ? value.map(Number) : numbersOf(value);
  }

  /** @returns {ParticleDefinition[]} Particle definitions of the system. */
  get definitions() {
    return listOf(this.raw['Particle Definitions'], 'Particle Definition').map((definition) =>
      ParticleDefinition.from(definition),
    );
  }
}
