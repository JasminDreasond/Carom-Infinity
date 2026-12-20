/**
 * The sounds a level makes.
 *
 * A level never points at a `.wav`: it points at an `.Audio.txt`, and the file
 * says how to play it. The eight classes under `CAudio*` are the eight ways
 * that can go, and they compose — a `CAudioSeriesFromSet` holds a list of
 * them, and each one can be a `CAudioAdjustVolume` around a
 * `CAudioRandomFrequency` around a `CAudioSound`.
 *
 * ```js
 * const sound = AudioNode.from(raw);
 * sound.pick(random); // 'Mascot/Happy Backflip 2'
 * ```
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
   * @param {Record<string, any>} raw Parsed `CAudio*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Wraps a node, or returns an empty one.
   *
   * @param {unknown} raw Parsed `CAudio*` node.
   * @returns {AudioNode} The node.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new AudioNode();

    return new AudioNode(/** @type {Record<string, any>} */ (raw));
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
   * The children of a set, or this node when it is a leaf.
   *
   * A set wraps its children in `Audio Set`, and a child is either a nested
   * node or a bare path to a `.wav` — the format uses both.
   *
   * @returns {AudioNode[]} The children, in file order.
   */
  get children() {
    const list = this.raw['Audio Set']?.Audio ?? this.raw.Audio;
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map((item) =>
      typeof item === 'string'
        ? new AudioNode({ __class__: 'CAudioSound', Sound: item })
        : new AudioNode(item),
    );
  }

  /**
   * Resolves the node to something playable.
   *
   * A node that cannot be resolved is silent, which is what the game does: a
   * missing sound must not stop the level.
   *
   * @param {import('#data/Random.js').Random} random Generator, for the random nodes.
   * @returns {AudioClip | undefined} The clip, or `undefined` for silence.
   */
  resolve(random) {
    switch (this.type) {
      case 'CAudioSound':
        return clip(String(this.raw.Sound ?? ''), 1, 1);

      case 'CAudioAdjustVolume':
        return shift(this.resolveChild(random), { volume: Number(this.raw.Volume ?? 1) });

      case 'CAudioAdjustFrequency':
        return shift(this.resolveChild(random), { frequency: Number(this.raw.Frequency ?? 1) });

      case 'CAudioRandomFrequency':
        return shift(this.resolveChild(random), {
          frequency: random.float(
            Number(this.raw['Min Frequency'] ?? 1),
            Number(this.raw['Max Frequency'] ?? 1),
          ),
        });

      case 'CAudioSet':
        return this.resolveChild(random);

      case 'CAudioRandomFromSet': {
        const children = this.children;

        return children.length === 0
          ? undefined
          : children[random.integer(0, children.length - 1)].resolve(random);
      }

      case 'CAudioSeriesFromSet':
        // The engine walks the set in order; a caller that wants the sequence
        // advances `Next Set Index` and calls again.
        return this.resolveChild(random);

      case 'CAudioShuffledFromSet': {
        const children = this.children;

        return children.length === 0
          ? undefined
          : children[random.integer(0, children.length - 1)].resolve(random);
      }

      default:
        return undefined;
    }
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
  if (sound.length === 0 || sound === '!None' || sound === '!None.wav') return undefined;

  return { sound, volume, frequency };
}

/**
 * Applies a multiplier to a clip, if there is one.
 *
 * @param {AudioClip | undefined} target Clip to change.
 * @param {{ volume?: number; frequency?: number }} change Multipliers to apply.
 * @returns {AudioClip | undefined} The clip, or `undefined` when there was none.
 */
function shift(target, change) {
  if (target === undefined) return undefined;

  return {
    sound: target.sound,
    volume: target.volume * (change.volume ?? 1),
    frequency: target.frequency * (change.frequency ?? 1),
  };
}
