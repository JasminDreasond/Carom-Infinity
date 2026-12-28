import { FrameSelector } from '#data/FrameSelector.js';

/**
 * The mascot, and the tutorial pages it points at.
 *
 * The mascot is the character in the corner that reacts to what the player
 * does. A `CMascotAnimation` is a named clip with an idle loop; the tutorial is
 * a separate page the mascot points at, keyed by the same event name.
 *
 * ```js
 * const mascot = Mascot.from(animations);
 * mascot.play('Happy');   // the clip to draw
 * mascot.tutorial('First Power Up');
 * ```
 *
 * @module game/Mascot
 */

/**
 * One animation of the mascot.
 */
export class MascotClip {
  /**
   * @param {MascotAnimation} raw Parsed `CMascotAnimation*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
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
   * Name the game uses to play the clip.
   *
   * @returns {string} The name.
   */
  get name() {
    return String(this.raw.Name ?? '');
  }

  /**
   * Whether the clip loops.
   *
   * @returns {boolean} `true` for the idle loop.
   */
  get loops() {
    return this.type === 'CMascotAnimationIdle' || Number(this.raw.Loop ?? 0) !== 0;
  }

  /**
   * The frames to draw.
   *
   * @returns {FrameSelector | undefined} The selector, when the clip has one.
   */
  get frames() {
    return FrameSelector.from(this.raw.Animation ?? this.raw.Sequence);
  }

  /**
   * The clips this one groups, when it is a group.
   *
   * @returns {string[]} The names, in file order.
   */
  get children() {
    const list = this.raw.Animation ?? this.raw.Animations;
    if (list === undefined || typeof list !== 'object') return [];

    return (Array.isArray(list) ? list : [list])
      .map((item) => String(/** @type {ReflexiveObject | undefined} */ (item)?.Name ?? ''))
      .filter((name) => name.length > 0);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `MascotClip(${this.name || this.type})`;
  }
}

/**
 * The mascot of a round.
 */
export class Mascot {
  /**
   * @param {MascotClip[]} [clips] Clips the mascot knows.
   */
  constructor(clips = []) {
    /** Clips, keyed by the name the game uses. */
    this.clips = new Map(clips.map((clip) => [clip.name, clip]));
    /** Clip that is playing. */
    this.current = undefined;
  }

  /**
   * Reads every clip of a mascot.
   *
   * @param {unknown} raw Parsed `CMascotAnimation*` node, or a list of them.
   * @returns {Mascot} The mascot.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new Mascot();

    const list = Array.isArray(raw) ? raw : [raw];

    return new Mascot(list.map((item) => new MascotClip(item)));
  }

  /**
   * Starts a clip.
   *
   * @param {string} name Clip to play.
   * @returns {MascotClip | undefined} The clip, or `undefined` when unknown.
   */
  play(name) {
    this.current = this.clips.get(name);

    return this.current;
  }

  /**
   * Looks a clip up without playing it.
   *
   * @param {string} name Clip to look for.
   * @returns {MascotClip | undefined} The clip, when it exists.
   */
  get(name) {
    return this.clips.get(name);
  }

  /**
   * How many clips the mascot knows.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.clips.size;
  }
}

/**
 * One tutorial page.
 *
 * A `.Tutorial.txt` is what a `CActionDisplayTutialPage` opens; the level only
 * stores its name.
 */
export class Tutorial {
  /**
   * @param {ReflexiveObject} raw Parsed `CTutorial` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a tutorial page.
   *
   * @param {unknown} raw Parsed `CTutorial` node.
   * @returns {Tutorial} The page.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Tutorial();

    return new Tutorial(/** @type {ReflexiveObject} */ (raw));
  }

  /**
   * Title shown above the text.
   *
   * @returns {string} The title.
   */
  get title() {
    return String(this.raw['Title Text'] ?? '');
  }

  /**
   * Body of the page.
   *
   * @returns {string} The text.
   */
  get text() {
    return String(this.raw.Text ?? '');
  }

  /**
   * Image drawn next to the text.
   *
   * @returns {string} Path below `Resources/`, or an empty string.
   */
  get art() {
    return String(this.raw.Art ?? '');
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Tutorial(${this.title || this.text.slice(0, 24)})`;
  }
}

/**
 * The tutorial pages the player has seen.
 *
 * `CTutorialHistory` is what makes a page show up once and never again.
 */
export class TutorialHistory {
  /**
   * @param {Iterable<string>} [seen] Pages already shown.
   */
  constructor(seen = []) {
    /** Pages already shown. */
    this.seen = new Set(seen);
  }

  /**
   * Reads the history of a profile.
   *
   * @param {unknown} raw Parsed `CTutorialHistory` node.
   * @returns {TutorialHistory} The history.
   */
  static from(raw) {
    const list = /** @type {ReflexiveObject | undefined} */ (raw)?.Tutorial;
    if (list === undefined) return new TutorialHistory();

    return new TutorialHistory((Array.isArray(list) ? list : [list]).map(String));
  }

  /**
   * Whether a page was already shown.
   *
   * @param {string} name Page to look for.
   * @returns {boolean} `true` when it was.
   */
  has(name) {
    return this.seen.has(name);
  }

  /**
   * Marks a page as shown.
   *
   * @param {string} name Page to remember.
   * @returns {boolean} `true` when the page is new.
   */
  mark(name) {
    if (this.seen.has(name)) return false;

    this.seen.add(name);

    return true;
  }
}
