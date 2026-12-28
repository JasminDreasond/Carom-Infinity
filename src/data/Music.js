import { Random } from '#data/Random.js';

/**
 * What plays while the round runs.
 *
 * A round does not name a track: it names a *picker*, and the picker decides.
 * The indirection is what lets the same level play the menu theme, a specific
 * track, or nothing at all, without the level knowing.
 *
 * ```js
 * const music = MusicPicker.from(round.raw['Music To Play']);
 * music.resolve(); // 'Volcanic/Volcanic.ogg', or undefined for silence
 * ```
 *
 * The game has `CMusicPicker` and its three subclasses, plus `CMusicMixer`
 * and `CMusicMixerData`, which is what actually cross-fades between two
 * tracks.
 *
 * @module game/Music
 */

/**
 * The three ways a round can choose its music.
 *
 * @typedef {'default' | 'choose' | 'none'} MusicMode
 */

/**
 * The music of a round.
 */
export class MusicPicker {
  /**
   * @param {MusicMode} mode How the round chooses.
   * @param {string} [track] Track to play, when `mode` is `'choose'`.
   */
  constructor(mode = 'default', track) {
    /** How the round chooses. */
    this.mode = mode;
    /** Track to play, when {@link mode} is `'choose'`. */
    this.track = track;
  }

  /**
   * Reads a `Music To Play` node.
   *
   * @param {unknown} raw Parsed `CMusicPicker*` node.
   * @returns {MusicPicker} The picker.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new MusicPicker('default');
    }

    const candidate = /** @type {ReflexiveObject} */ (raw);
    const node =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    switch (node.__class__) {
      case 'CMusicPickerNoMusic':
        return new MusicPicker('none');

      case 'CMusicPickerChooseMusic':
        return new MusicPicker('choose', String(node['Music To Play'] ?? ''));

      case 'CMusicPickerDefault':
      default:
        return new MusicPicker('default');
    }
  }

  /**
   * Whether the round is silent.
   *
   * @returns {boolean} `true` for `CMusicPickerNoMusic`.
   */
  get isSilent() {
    return this.mode === 'none';
  }

  /**
   * The track to play.
   *
   * @param {string} [fallback] Track the quest plays, used by the `default` mode.
   * @returns {string | undefined} Path below `Music/`, or `undefined` for silence.
   */
  resolve(fallback) {
    if (this.mode === 'none') return undefined;
    if (this.mode === 'choose') return this.track;

    return fallback;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `MusicPicker(${this.mode}${this.track ? `: ${this.track}` : ''})`;
  }
}

/**
 * Cross-fades between two tracks.
 *
 * `CMusicMixer` is what the engine uses when a round changes the music part
 * way through: the outgoing track fades out while the incoming one fades in.
 * The mixer is a pure description of that cross-fade, so a caller can drive it
 * from a game loop without the engine.
 */
export class MusicMixer {
  /**
   * @param {{ duration?: number; data?: MusicMixerData; current?: number; queued?: number }} [options]
   *   `duration` is the cross-fade, in seconds.
   */
  constructor(options = {}) {
    /** Track that is playing, or `undefined` for silence.
     *
     * @type {string | undefined}
     */
    this.current = undefined;
    /** Track being faded in, when a cross-fade is running.
     *
     * @type {string | undefined}
     */
    this.incoming = undefined;
    /** Seconds the cross-fade takes. */
    this.duration = options.duration ?? 1;
    /** Seconds the current cross-fade has been running. */
    this.elapsed = 0;
    /** The `CMusicMixerData` the mixer is playing, when it came from a document. */
    this.data = options.data;
    /** `Debug/Cur Song Index` of the document, when present. */
    this.currentIndex = options.current ?? -1;
    /** `Debug/Qued Song Index` of the document, when present. */
    this.queuedIndex = options.queued ?? -1;
  }

  /**
   * Reads a `CMusicMixer` document.
   *
   * `CMusicMixer` wraps `CMusicMixerData` under `Mixer Data` and adds two
   * editor-only debug indexes. Both the document and a bare `CMusicMixerData`
   * are accepted.
   *
   * @param {unknown} raw Parsed `CMusicMixer` or `CMusicMixerData` node.
   * @returns {MusicMixer} The mixer.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new MusicMixer();

    const document = /** @type {ReflexiveObject} */ (raw);
    const data = MusicMixerData.from(document['Mixer Data'] ?? document);

    return new MusicMixer({
      duration: data.duration > 0 ? data.duration : 1,
      data,
      current: Number(document['Debug/Cur Song Index'] ?? -1),
      queued: Number(document['Debug/Qued Song Index'] ?? -1),
    });
  }

  /**
   * Whether a cross-fade is running.
   *
   * @returns {boolean} `true` while the two tracks are mixed.
   */
  get isCrossfading() {
    return this.incoming !== undefined;
  }

  /**
   * Volume of the outgoing track, `1` being full.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get outgoingVolume() {
    if (!this.isCrossfading) return this.current === undefined ? 0 : 1;

    return 1 - Math.min(1, this.elapsed / this.duration);
  }

  /**
   * Volume of the incoming track, `1` being full.
   *
   * @returns {number} A number in `[0, 1]`.
   */
  get incomingVolume() {
    if (!this.isCrossfading) return 0;

    return Math.min(1, this.elapsed / this.duration);
  }

  /**
   * Starts a cross-fade to another track.
   *
   * @param {string | undefined} track Track to fade in, or `undefined` to fade out.
   * @returns {this} The mixer, for chaining.
   */
  play(track) {
    if (track === this.current) return this;

    if (this.isCrossfading) this.current = this.incoming;

    this.incoming = track;
    this.elapsed = 0;

    return this;
  }

  /**
   * Advances the cross-fade.
   *
   * @param {number} seconds Seconds since the last frame.
   * @returns {this} The mixer, for chaining.
   */
  update(seconds) {
    if (!this.isCrossfading) return this;

    this.elapsed += seconds;

    if (this.elapsed >= this.duration) {
      this.current = this.incoming;
      this.incoming = undefined;
      this.elapsed = 0;
    }

    return this;
  }
}

/**
 * The three mixes an environment can play, plus how long a cross-fade takes.
 *
 * `CMusicMixerData` is what `Background.music` points at. The game ships one
 * typo in the property name (`Ambiant Song`), so both spellings are accepted.
 */
export class MusicMixerData {
  /**
   * @param {string[] | ReflexiveObject} [tracks] Tracks to choose from, or
   *   a parsed `CMusicMixerData` node.
   * @param {{ duration?: number }} [options] Extra options when `tracks` is an array.
   */
  constructor(tracks = [], options = {}) {
    if (tracks !== null && typeof tracks === 'object' && !Array.isArray(tracks)) {
      const raw = tracks;
      const ambient =
        typeof raw['Ambient Song'] === 'string' && raw['Ambient Song'].length > 0
          ? raw['Ambient Song']
          : raw['Ambiant Song'];

      /** @type {string[]} */
      const parsed = /** @type {string[]} */ (
        [raw['Full Mix Song'], raw['Med Mix Song'], ambient].filter(
          (track) => typeof track === 'string' && track.length > 0,
        )
      );

      /** Tracks to choose from. */
      this.tracks = parsed;
      /** Cross-fade duration, in seconds. */
      this.duration = Number(raw['Num Seconds To Switch'] ?? 0);
      /** Full mix track, when the node came from a document. */
      this.fullMix = typeof raw['Full Mix Song'] === 'string' ? raw['Full Mix Song'] : undefined;
      /** Medium mix track, when the node came from a document. */
      this.mediumMix = typeof raw['Med Mix Song'] === 'string' ? raw['Med Mix Song'] : undefined;
      /** Ambient track, when the node came from a document. */
      this.ambient = typeof ambient === 'string' && ambient.length > 0 ? ambient : undefined;
    } else {
      /** Tracks to choose from. */
      this.tracks = [...tracks];
      /** Cross-fade duration, in seconds. */
      this.duration = options.duration ?? 0;
      /** Full mix track, when known. */
      this.fullMix = undefined;
      /** Medium mix track, when known. */
      this.mediumMix = undefined;
      /** Ambient track, when known. */
      this.ambient = undefined;
    }

    /** Track that is playing.
     *
     * @type {string | undefined}
     */
    this.current = undefined;
  }

  /**
   * Reads a `CMusicMixerData` node.
   *
   * @param {unknown} raw Parsed node.
   * @returns {MusicMixerData} The data, empty when `raw` is not a node.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new MusicMixerData();
    }

    const candidate = /** @type {ReflexiveObject} */ (raw);
    const node =
      typeof candidate.__class__ !== 'string' &&
      candidate.data !== null &&
      typeof candidate.data === 'object' &&
      !Array.isArray(candidate.data)
        ? candidate.data
        : candidate;

    return new MusicMixerData(node);
  }

  /**
   * Picks a track, avoiding the one already playing.
   *
   * @param {Random} random Generator to draw from.
   * @returns {string | undefined} The track, or `undefined` when there is none.
   */
  next(random) {
    /** @type {string[]} */
    const pool =
      this.tracks.length > 1 ? this.tracks.filter((track) => track !== this.current) : this.tracks;

    this.current = random.pick(pool);

    return this.current;
  }
}
