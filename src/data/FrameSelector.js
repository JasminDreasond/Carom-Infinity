/**
 * How anything animated picks the frame it draws.
 *
 * Every visual in the game — a brick, a decal, a power-up, a HUD element —
 * names a `C*FrameSelector` and the engine asks it for a frame. The game has
 * seven of them; they are small, but a level that gets one wrong animates at
 * the wrong speed or not at all.
 *
 * ```js
 * const selector = FrameSelector.from({ __class__: 'CLoopFrameSelector', Image: 'x', Speed: 30 });
 * selector.frameAt(1); // frame 30
 * ```
 *
 * @module game/FrameSelector
 */

/**
 * A sprite sheet, and the frame it shows at a point in time.
 */
export class FrameSelector {
  /**
   * @param {ReflexiveObject} raw Parsed `C*FrameSelector` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Wraps a node, or returns `undefined` when there is nothing to animate.
   *
   * @param {unknown} raw Parsed node.
   * @returns {FrameSelector | undefined} The selector, when `raw` is one.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined;

    return new FrameSelector(/** @type {ReflexiveObject} */ (raw));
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
   * Sprite sheet the frames come from.
   *
   * @returns {string} Path below `Resources/`.
   */
  get image() {
    return String(this.raw.Image ?? '');
  }

  /**
   * Frames per second the sheet is played at.
   *
   * @returns {number} The speed, or `0` when the sheet is static.
   */
  get speed() {
    return Number(this.raw.Speed ?? 0);
  }

  /**
   * Frame the animation starts on.
   *
   * @returns {number} The frame index.
   */
  get startFrame() {
    return Number(this.raw['Start Frame'] ?? 0);
  }

  /**
   * Whether the sheet plays at all.
   *
   * @returns {boolean} `true` when the sheet animates.
   */
  get isAnimated() {
    return this.type !== 'CStillFrameSelector' && this.type !== 'CNonAnimatedFrameSelector';
  }

  /**
   * The frame the selector shows after `elapsed` seconds.
   *
   * `CLoopFrameSelector` restarts, `CPingPongFrameSelector` bounces off the
   * last frame, and `CSyncWithBrickFrameSelector` follows the brick it is
   * attached to, which the caller resolves by passing the frame in `options`.
   *
   * @param {number} elapsed Seconds since the animation started.
   * @param {{ frames?: number; frame?: number }} [options]
   *   `frames` is the length of the sheet; `frame` is the current frame of the
   *   brick, for the selectors that follow it.
   * @returns {number} The frame index.
   */
  frameAt(elapsed, options = {}) {
    const frames = Math.max(1, options.frames ?? Number.MAX_SAFE_INTEGER);

    switch (this.type) {
      case 'CStillFrameSelector':
        return Number(this.raw.Frame ?? 0);

      case 'CNonAnimatedFrameSelector':
      case 'CSyncWithBrickFrameSelector':
        return options.frame ?? 0;

      case 'CFrameFrameSelector':
        return 0;

      case 'CPingPongFrameSelector': {
        if (frames <= 1) return 0;

        const period = (frames - 1) * 2;
        const cycle = Math.abs(this.speed * elapsed) % period;
        const frame = cycle <= frames - 1 ? cycle : period - cycle;

        return Math.max(0, Math.min(frames - 1, Math.floor(frame)));
      }

      case 'CLoopFrameSelector':
      default: {
        if (this.speed <= 0) return this.startFrame;

        const frame = (this.startFrame + Math.floor(this.speed * elapsed)) % frames;

        return frame < 0 ? frame + frames : frame;
      }
    }
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `${this.type}(${this.image}${this.speed > 0 ? ` @${this.speed}fps` : ''})`;
  }
}
