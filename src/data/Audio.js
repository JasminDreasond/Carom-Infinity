/**
 * The sounds a level makes.
 *
 * A level never points at a `.wav`: it points at an `.Audio.txt`, and the file
 * says how to play it. The `CAudio*` classes are the ways that can go, and they
 * compose — a `CAudioSeriesFromSet` holds a list of them, and each one can be a
 * `CAudioAdjustVolume` around a `CAudioRandomFrequency` around a
 * `CAudioSound`.
 *
 * ```js
 * const sound = AudioNode.from(raw);
 * sound.pick(random); // 'Mascot/Happy Backflip 2'
 * ```
 *
 * The class names and their properties are the ones the game registers for
 * audio nodes:
 *
 * | Class | Properties |
 * | :---- | :--------- |
 * | `CAudioSound` | `Sound` |
 * | `CAudioAdjustVolume` | `Audio`, `Percentage` |
 * | `CAudioAdjustFrequency` | `Audio`, `Pitch Ratio` |
 * | `CAudioRandomFrequency` | `Audio`, `Lower Pitch Ratio Limit`, `Higher Pitch Ratio Limit` |
 * | `CAudioRandomVolume` | `Audio`, `Lower Volume Ratio Limit`, `Higher Volume Ratio Limit` |
 * | `CAudioSet` / `CAudioArray` | `Audio Set` |
 * | `CAudioSeriesFromSet` | `Audio Set`, `Next Set Index` |
 * | `CAudioShuffledFromSet` | `Audio Set` |
 * | `CAudioRandomFromSet` | `Audio Set` |
 *
 * @module game/Audio
 */

/**
 * What a node resolved to.
 *
 * @typedef {object} AudioClip
 * @property {string} sound Path below `Sounds/`.
 * @property {number} volume Multiplier, `1` being unmodified.
 * @property {number} frequency Multiplier for the playback rate, `1` being unmodified.
 */

/**
 * One node of an `.Audio.txt` file.
 */
export class AudioNode {
  /**
   * @param {AudioGroup} raw Parsed `CAudio*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
    /**
     * Cursor used by `CAudioSeriesFromSet`.
     *
     * @type {number | undefined}
     */
    this.cursor = undefined;
    /**
     * Remaining indexes used by `CAudioShuffledFromSet`.
     *
     * @type {number[]}
     */
    this.bag = [];
    /**
     * Last index returned by `CAudioShuffledFromSet`.
     *
     * @type {number | undefined}
     */
    this.lastIndex = undefined;
  }

  /**
   * Wraps a node, or returns an empty one.
   *
   * The `audio-groups` builder stores documents in a `ReflexiveDocument`
   * envelope (`{ key, class, path, data }`). Both the raw node and the
   * envelope are accepted so callers do not have to unwrap it themselves.
   *
   * @param {unknown} raw Parsed `CAudio*` node.
   * @returns {AudioNode} The node.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new AudioNode();

    const node = /** @type {ReflexiveObject} */ (raw);
    const isEnvelope =
      typeof node.__class__ !== 'string' &&
      node.data !== null &&
      typeof node.data === 'object' &&
      !Array.isArray(node.data);

    return new AudioNode(/** @type {AudioGroup} */ (isEnvelope ? node.data : node));
  }

  /**
   * The class the file declares.
   *
   * @returns {string} The class name.
   */
  get type() {
    return String(this.raw.__class__ ?? '');
  }

  /**
   * Path of the sound of a leaf node.
   *
   * @returns {string} Path below `Sounds/`, or an empty string.
   */
  get sound() {
    const value = this.raw.Sound ?? this.raw.Audio ?? this.raw['Sound Path'] ?? '';

    return typeof value === 'string' ? value : '';
  }

  /**
   * Volume multiplier of a `CAudioAdjustVolume` node.
   *
   * The game calls the property `Percentage`; older data and hand-written
   * fixtures also use `Volume` or `Volume Ratio`.
   *
   * @returns {number} The multiplier, `1` when unset.
   */
  get volume() {
    return (
      this.#number('Percentage') ?? this.#number('Volume') ?? this.#number('Volume Ratio') ?? 1
    );
  }

  /**
   * Pitch multiplier of a `CAudioAdjustFrequency` node.
   *
   * @returns {number} The multiplier, `1` when unset.
   */
  get pitchRatio() {
    return this.#number('Pitch Ratio') ?? this.#number('Frequency') ?? 1;
  }

  /**
   * The children of a set, or this node when it is a leaf.
   *
   * A set wraps its children in `Audio Set`, and a child is either a nested
   * node or a bare path to a `.wav` — the format uses both.
   *
   * @returns {AudioNode[]} The children, in file order.
   */
  get children() {
    if (this.type === 'CAudioSound') return [];

    const list = this.#childList();
    if (list === undefined) return [];

    const items = Array.isArray(list) ? list : [list];
    /** @type {AudioNode[]} */
    const children = [];

    for (const item of items) {
      if (typeof item === 'string') {
        children.push(new AudioNode({ __class__: 'CAudioSound', Sound: item }));
      } else if (item !== null && typeof item === 'object') {
        children.push(new AudioNode(item));
      }
    }

    return children;
  }

  /**
   * Returns the raw child list of a set or wrapper.
   *
   * `CAudioAdjustVolume` and `CAudioAdjustFrequency` wrap their child in
   * `Volume`/`Frequency`, while the set classes use `Audio Set`, `Random List`
   * or `Audio`.
   *
   * @returns {unknown} The raw list, node or `undefined`.
   */
  #childList() {
    const set = this.raw['Audio Set'];

    if (set !== null && typeof set === 'object' && !Array.isArray(set) && 'Audio' in set) {
      return set.Audio;
    }

    for (const key of [
      'Audio Set',
      'Random List',
      'Audio',
      'Array Item',
      'Volume',
      'Frequency',
      'Sound',
    ]) {
      const value = this.raw[key];

      if (value !== null && typeof value === 'object') return value;
      if (typeof value === 'string' && value.length > 0) return value;
    }

    return undefined;
  }

  /**
   * Resolves the node to something playable.
   *
   * A node that cannot be resolved is silent, which is what the game does: a
   * missing sound must not stop the level.
   *
   * `CAudioSet` and `CAudioArray` can hold more than one clip; use
   * {@link resolveAll} when every simultaneous clip matters.
   *
   * @param {import('#data/Random.js').Random} random Generator, for the random nodes.
   * @returns {AudioClip | undefined} The clip, or `undefined` for silence.
   */
  resolve(random) {
    return this.resolveAll(random)[0];
  }

  /**
   * Resolves every clip the node produces.
   *
   * Most nodes produce zero or one clip. `CAudioSet` and `CAudioArray` can
   * produce several simultaneous clips, which is why this method exists next to
   * {@link resolve}.
   *
   * @param {import('#data/Random.js').Random} random Generator, for the random nodes.
   * @returns {AudioClip[]} The clips, in playback order.
   */
  resolveAll(random) {
    switch (this.type) {
      case 'CAudioSound': {
        const sound = clip(this.sound, 1, 1);

        return sound === undefined ? [] : [sound];
      }

      case 'CAudioAdjustVolume':
        return this.resolveChildren(random).map((target) => shift(target, { volume: this.volume }));

      case 'CAudioAdjustFrequency':
        return this.resolveChildren(random).map((target) =>
          shift(target, { frequency: this.pitchRatio }),
        );

      case 'CAudioRandomFrequency': {
        const targets = this.resolveChildren(random);
        if (targets.length === 0) return [];

        const min = this.#number('Lower Pitch Ratio Limit') ?? this.#number('Min Frequency') ?? 1;
        const max =
          this.#number('Higher Pitch Ratio Limit') ?? this.#number('Max Frequency') ?? min;
        const factor = random.float(Math.min(min, max), Math.max(min, max));

        return targets.map((target) => shift(target, { frequency: factor }));
      }

      case 'CAudioRandomVolume': {
        const children = this.resolveChildren(random);
        const targets =
          children.length > 0
            ? children
            : [clip(this.sound, 1, 1)].filter((sound) => sound !== undefined);

        if (targets.length === 0) return [];

        const min = this.#number('Lower Volume Ratio Limit') ?? 1;
        const max = this.#number('Higher Volume Ratio Limit') ?? min;
        const factor = random.float(Math.min(min, max), Math.max(min, max));

        return targets.map((target) => shift(target, { volume: factor }));
      }

      case 'CAudioSet':
      case 'CAudioArray':
        return this.resolveChildren(random);

      case 'CAudioSeriesFromSet': {
        const children = this.children;
        if (children.length === 0) return [];

        if (this.cursor === undefined) {
          const start = Number(this.raw['Next Set Index'] ?? 0);

          this.cursor = Number.isFinite(start) ? start : 0;
        }

        const index = ((this.cursor % children.length) + children.length) % children.length;

        this.cursor = (index + 1) % children.length;

        return children[index].resolveAll(random);
      }

      case 'CAudioRandomFromSet': {
        const children = this.children;

        return children.length === 0
          ? []
          : children[random.integer(0, children.length - 1)].resolveAll(random);
      }

      case 'CAudioShuffledFromSet': {
        const children = this.children;
        if (children.length === 0) return [];

        if (this.bag.length === 0) {
          this.bag = random.shuffle(children.map((_, index) => index));

          // The game promises a sound is never played twice in a row, even
          // across the boundary between two shuffles.
          if (this.bag.length > 1 && this.bag[this.bag.length - 1] === this.lastIndex) {
            [this.bag[0], this.bag[this.bag.length - 1]] = [
              this.bag[this.bag.length - 1],
              this.bag[0],
            ];
          }
        }

        const index = /** @type {number} */ (this.bag.pop());

        this.lastIndex = index;

        return children[index].resolveAll(random);
      }

      default:
        return [];
    }
  }

  /**
   * Resolves every child and flattens the result.
   *
   * @param {import('#data/Random.js').Random} random Generator.
   * @returns {AudioClip[]} The clips.
   */
  resolveChildren(random) {
    return this.children.flatMap((child) => child.resolveAll(random));
  }

  /**
   * Resolves the first child, which is what every wrapper around a single
   * sound does.
   *
   * @param {import('#data/Random.js').Random} random Generator.
   * @returns {AudioClip | undefined} The clip.
   */
  resolveChild(random) {
    return this.children[0]?.resolve(random);
  }

  /**
   * Reads a numeric property, ignoring nested nodes that happen to share a
   * name with a number (`Frequency` is both a node and a legacy number).
   *
   * @param {string} key Property name.
   * @returns {number | undefined} The value, when it is a finite number.
   */
  #number(key) {
    const value = this.raw[key];

    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);

      return Number.isFinite(parsed) ? parsed : undefined;
    }

    return undefined;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `AudioNode(${this.type || 'empty'})`;
  }
}

/**
 * Builds a clip, dropping the silence.
 *
 * @param {string} sound Path below `Sounds/`.
 * @param {number} volume Volume multiplier.
 * @param {number} frequency Frequency multiplier.
 * @returns {AudioClip | undefined} The clip, or `undefined` for silence.
 */
function clip(sound, volume, frequency) {
  if (sound.length === 0 || sound === '!None' || sound.startsWith('!None.')) return undefined;

  return { sound, volume, frequency };
}

/**
 * Applies a multiplier to a clip.
 *
 * @param {AudioClip} target Clip to change.
 * @param {{ volume?: number; frequency?: number }} change Multipliers to apply.
 * @returns {AudioClip} The changed clip.
 */
function shift(target, change) {
  return {
    sound: target.sound,
    volume: target.volume * (change.volume ?? 1),
    frequency: target.frequency * (change.frequency ?? 1),
  };
}
