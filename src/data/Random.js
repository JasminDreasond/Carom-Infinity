/**
 * The random number generator the game plays with.
 *
 * A level is full of "random" events — which power-up a brick drops, which
 * branch of a lottery fires, where a starfish appears — and none of them can be
 * `Math.random()`: a replay has to produce the same run, and a test that only
 * fails one time in a thousand is worse than no test.
 *
 * The generator is a 32-bit xorshift seeded from a string, so the same seed
 * always yields the same sequence:
 *
 * ```js
 * const random = new Random('level-1');
 * random.pick(['Fire Ball', 'Bomb']); // always the same first pick
 * ```
 *
 * It is a **simulation** generator, not a cryptographic one.
 */
export class Random {
  /**
   * @param {string | number} [seed] Seed to start from.
   */
  constructor(seed = 0x2f6e2b1) {
    /** Current state of the generator. */
    this.seed = typeof seed === 'number' ? seed : Random.hash(String(seed));

    // A zero state would make xorshift produce zero forever.
    if (this.state === 0) this.seed = 0x2f6e2b1;
  }

  /**
   * Hashes a string into a 32-bit seed (FNV-1a).
   *
   * @param {string} value String to hash.
   * @returns {number} The seed.
   */
  static hash(value) {
    let hash = 0x811c9dc5;

    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }

    return hash >>> 0;
  }

  /**
   * The internal state. Assigning a seed restarts the sequence.
   *
   * @returns {number} The current state.
   */
  get state() {
    return this.seed;
  }

  /**
   * Restarts the sequence from a seed.
   *
   * @param {string | number} seed Seed to restart from.
   * @returns {this} The generator, for chaining.
   */
  reseed(seed) {
    this.seed = typeof seed === 'number' ? seed : Random.hash(String(seed));
    if (this.state === 0) this.seed = 0x2f6e2b1;

    return this;
  }

  /**
   * Advances the generator.
   *
   * @returns {number} A number in `[0, 1)`.
   */
  next() {
    let state = this.seed;

    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    this.seed = state >>> 0;

    return this.seed / 0x100000000;
  }

  /**
   * A random integer in `[min, max]`, both inclusive.
   *
   * @param {number} min Lower bound.
   * @param {number} max Upper bound.
   * @returns {number} The integer.
   */
  integer(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /**
   * A random number in `[min, max)`.
   *
   * @param {number} min Lower bound.
   * @param {number} max Upper bound.
   * @returns {number} The number.
   */
  float(min = 0, max = 1) {
    return min + this.next() * (max - min);
  }

  /**
   * A random element of a list.
   *
   * @template T
   * @param {readonly T[]} items Items to pick from.
   * @returns {T | undefined} The element, or `undefined` when the list is empty.
   */
  pick(items) {
    if (items.length === 0) return undefined;

    return items[Math.floor(this.next() * items.length)];
  }

  /**
   * A copy of a list, shuffled with the Fisher-Yates algorithm.
   *
   * @template T
   * @param {readonly T[]} items Items to shuffle.
   * @returns {T[]} A new, shuffled array.
   */
  shuffle(items) {
    const copy = [...items];

    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(this.next() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }

    return copy;
  }

  /**
   * Picks an element with a probability proportional to its weight.
   *
   * This is the rule the editor calls "Power up Weight": the manual works
   * through the same example, where a weight of 3 against a weight of 1 is a
   * three-in-four chance.
   *
   * @template T
   * @param {readonly T[]} items Items to pick from.
   * @param {(item: T) => number} weight Weight of one item; `0` excludes it.
   * @returns {T | undefined} The element, or `undefined` when every weight is `0`.
   */
  weighted(items, weight) {
    const weights = items.map((item) => Math.max(0, weight(item)));
    const total = weights.reduce((sum, value) => sum + value, 0);

    if (total <= 0) return undefined;

    let target = this.next() * total;

    for (const [index, value] of weights.entries()) {
      target -= value;
      if (target < 0) return items[index];
    }

    // Floating point can leave `target` a hair above zero.
    return items[items.length - 1];
  }

  /**
   * Returns a `() => number` bound to this generator.
   *
   * @returns {() => number} The generator, as a function.
   */
  toFunction() {
    return () => this.next();
  }
}
