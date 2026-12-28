/**
 * The image pipeline.
 *
 * Everything the game draws is a `CFrame`: a reference-counted bitmap, or a
 * *view* over one. The editor never copies pixels to move an image — it wraps
 * the frame in a proxy that applies the transform at draw time. The game has
 * one class per proxy, and they all compose:
 *
 * ```js
 * const frame = Frame.solid(64, 64, 'brick.png');
 * const moved = frame.offset(10, 20).rotate(45).opacity(0.5);
 *
 * moved.width;   // 64
 * moved.chain;   // ['offset', 'rotate', 'opacity']
 * ```
 *
 * The class is lazy on purpose: {@link Frame#resolve} is what a renderer calls
 * once per frame, and it is the only method that walks the chain.
 *
 * @module game/Frame
 */

/**
 * How a frame is sampled when it is scaled.
 *
 * `CFrameImageIO` names the three the game ships.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const FILTER = Object.freeze({
  Nearest: 'nearest',
  Linear: 'linear',
  MipMap: 'mipmap',
});

/**
 * The transforms a proxy can apply, in the order they are applied.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const TRANSFORM = Object.freeze({
  Offset: 'offset',
  Rotate: 'rotate',
  Scale: 'scale',
  Opacity: 'opacity',
  Blur: 'blur',
  Tint: 'tint',
  Clip: 'clip',
});

/**
 * A drawable image, or a view over one.
 *
 * The game splits this over `CFrame`, `CStandAloneFrame` and the eleven
 * `C*ProxyFrame` subclasses; here they are one class with a `chain` of
 * transforms, because a proxy is only ever "the source, plus a change".
 */
export class Frame {
  /**
   * @param {object} options Frame description.
   * @param {number} [options.width] Width in pixels.
   * @param {number} [options.height] Height in pixels.
   * @param {string} [options.source] Path below `Resources/`, or a data URL.
   * @param {Frame} [options.parent] Frame this one is a view of.
   * @param {Array<{ transform: string, value: unknown }>} [options.chain] Transforms applied so far.
   */
  constructor(options = {}) {
    /** Width in pixels. */
    this.width = options.width ?? options.parent?.width ?? 0;
    /** Height in pixels. */
    this.height = options.height ?? options.parent?.height ?? 0;
    /** Path below `Resources/`, or a data URL. */
    this.source = options.source ?? options.parent?.source ?? '';
    /** Frame this one is a view of, when it is a proxy. */
    this.parent = options.parent;
    /** Transforms applied so far, outermost last. */
    this.chain = options.chain ?? [];
  }

  /**
   * Wraps a decoded image.
   *
   * @param {number} width Width in pixels.
   * @param {number} height Height in pixels.
   * @param {string} [source] Path below `Resources/`.
   * @returns {Frame} The frame.
   */
  static solid(width, height, source = '') {
    return new Frame({ width, height, source });
  }

  /**
   * Reads a `CFrameInfo` node, which is what a `.Frame` file holds.
   *
   * @param {unknown} raw Parsed `CFrameInfo` node.
   * @returns {Frame} The frame, empty when `raw` is not one.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new Frame();

    const node = /** @type {ReflexiveObject} */ (raw);

    return new Frame({
      width: Number(node.Width ?? node.width ?? 0),
      height: Number(node.Height ?? node.height ?? 0),
      source: String(node.Source ?? node.source ?? ''),
    });
  }

  /**
   * Whether this frame is a view over another one.
   *
   * @returns {boolean} `true` for a proxy.
   */
  get isProxy() {
    return this.parent !== undefined;
  }

  /**
   * The frame the chain starts at.
   *
   * @returns {Frame} The root frame.
   */
  get root() {
    return this.parent === undefined ? this : this.parent.root;
  }

  /**
   * How many transforms are applied.
   *
   * @returns {number} The depth of the chain.
   */
  get depth() {
    return this.chain.length;
  }

  /**
   * Builds a proxy.
   *
   * @param {string} transform Transform to apply.
   * @param {unknown} value Argument of the transform.
   * @returns {Frame} A new frame, sharing the source pixels.
   */
  #proxy(transform, value) {
    return new Frame({
      width: this.width,
      height: this.height,
      source: this.source,
      parent: this,
      chain: [...this.chain, { transform, value }],
    });
  }

  /**
   * Moves the image.
   *
   * @param {number} x Horizontal offset, in pixels.
   * @param {number} y Vertical offset, in pixels.
   * @returns {Frame} A new frame.
   */
  offset(x, y) {
    return this.#proxy(TRANSFORM.Offset, { x, y });
  }

  /**
   * Rotates the image.
   *
   * @param {number} degrees Clockwise rotation.
   * @returns {Frame} A new frame.
   */
  rotate(degrees) {
    return this.#proxy(TRANSFORM.Rotate, degrees);
  }

  /**
   * Scales the image.
   *
   * @param {number} x Horizontal factor.
   * @param {number} [y] Vertical factor; defaults to `x`.
   * @returns {Frame} A new frame.
   */
  scale(x, y = x) {
    return this.#proxy(TRANSFORM.Scale, { x, y });
  }

  /**
   * Changes the opacity.
   *
   * @param {number} value A number in `[0, 1]`.
   * @returns {Frame} A new frame.
   */
  opacity(value) {
    return this.#proxy(TRANSFORM.Opacity, Math.min(1, Math.max(0, value)));
  }

  /**
   * Blurs the image.
   *
   * @param {number} radius Radius in pixels.
   * @returns {Frame} A new frame.
   */
  blur(radius) {
    return this.#proxy(TRANSFORM.Blur, radius);
  }

  /**
   * Tints the image.
   *
   * @param {[number, number, number]} rgb Colour to multiply by.
   * @returns {Frame} A new frame.
   */
  tint(rgb) {
    return this.#proxy(TRANSFORM.Tint, rgb);
  }

  /**
   * Clips the image.
   *
   * @param {number} x Left edge.
   * @param {number} y Top edge.
   * @param {number} width Width.
   * @param {number} height Height.
   * @returns {Frame} A new frame.
   */
  clip(x, y, width, height) {
    return this.#proxy(TRANSFORM.Clip, { x, y, width, height });
  }

  /**
   * The size the renderer has to allocate.
   *
   * Only `scale` changes it, and only the last one wins, which is why it is
   * resolved here instead of in the renderer.
   *
   * @returns {{ width: number; height: number }} The size.
   */
  get size() {
    let { width, height } = this;

    for (const { transform, value } of this.chain) {
      if (transform !== TRANSFORM.Scale) continue;

      const scale = /** @type {{ x: number, y: number }} */ (value);
      width = Math.round(width * scale.x);
      height = Math.round(height * scale.y);
    }

    return { width, height };
  }

  /**
   * Applies the chain to a point.
   *
   * @param {number} x Horizontal position.
   * @param {number} y Vertical position.
   * @returns {{ x: number; y: number }} The transformed position.
   */
  apply(x, y) {
    let px = x;
    let py = y;

    for (const { transform, value } of this.chain) {
      if (transform === TRANSFORM.Offset) {
        const offset = /** @type {{ x: number, y: number }} */ (value);
        px += offset.x;
        py += offset.y;
      }
    }

    return { x: px, y: py };
  }

  /**
   * The frame as a renderer would read it.
   *
   * @returns {{ source: string; width: number; height: number; chain: string[] }} The description.
   */
  resolve() {
    const { width, height } = this.size;

    return {
      source: this.source,
      width,
      height,
      chain: this.chain.map((step) => step.transform),
    };
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    const chain = this.chain.map((step) => step.transform).join('>');

    return `Frame(${this.source || '?'} ${this.width}x${this.height}${chain ? ` ${chain}` : ''})`;
  }
}

/**
 * The colours of an image, as the game stores them.
 *
 * `CPaletteHolder` is a 256-entry palette; the alpha is a separate mask, which
 * is why the class keeps the two apart.
 */
export class Palette {
  /**
   * @param {Array<[number, number, number]>} [colors] RGB entries.
   */
  constructor(colors = []) {
    /** RGB entries, at most 256. */
    this.colors = colors.slice(0, 256);
  }

  /**
   * Reads a palette.
   *
   * @param {unknown} raw Parsed `CPaletteHolder` node.
   * @returns {Palette} The palette.
   */
  static from(raw) {
    const node = /** @type {ReflexiveObject | undefined} */ (raw);
    const list = node?.Colors ?? node?.Color;
    if (!Array.isArray(list)) return new Palette();

    return new Palette(
      list
        .filter((entry) => Array.isArray(entry) && entry.length >= 3)
        .map((entry) => {
          const [r, g, b] = /** @type {unknown[]} */ (entry);
          return [Number(r), Number(g), Number(b)];
        }),
    );
  }

  /**
   * How many entries the palette has.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.colors.length;
  }

  /**
   * Reads an entry.
   *
   * @param {number} index Entry to read.
   * @returns {[number, number, number] | undefined} The colour, when it exists.
   */
  at(index) {
    return this.colors[index];
  }
}

/**
 * The border of a resizable window.
 *
 * `CSkinBorder` and its two subclasses differ only in how they draw the
 * corners, so the class keeps the nine slices and lets the renderer decide.
 */
export class SkinBorder {
  /**
   * @param {object} [options] Border description.
   * @param {number} [options.size] Thickness of the border, in pixels.
   * @param {boolean} [options.alpha] Whether the border blends its corners.
   * @param {string} [options.source] Sprite sheet the nine slices come from.
   */
  constructor(options = {}) {
    /** Thickness of the border, in pixels. */
    this.size = options.size ?? 0;
    /** Whether the border blends its corners. */
    this.alpha = options.alpha ?? false;
    /** Sprite sheet the nine slices come from. */
    this.source = options.source ?? '';
  }

  /**
   * Reads a border.
   *
   * @param {unknown} raw Parsed `CSkinBorder` node.
   * @returns {SkinBorder} The border.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new SkinBorder();

    const node = /** @type {ReflexiveObject} */ (raw);

    return new SkinBorder({
      size: Number(node.Size ?? 0),
      alpha: node.__class__ === 'CAlphaSkinBorder' || Number(node.Alpha ?? 0) !== 0,
      source: String(node.Source ?? ''),
    });
  }

  /**
   * The nine slices, in the order a nine-patch is drawn.
   *
   * @param {number} width Width of the window.
   * @param {number} height Height of the window.
   * @returns {Array<{ x: number; y: number; width: number; height: number }>} The slices.
   */
  slices(width, height) {
    const size = this.size;
    if (size <= 0) return [];

    /** @type {Array<{ x: number; y: number; width: number; height: number }>} */
    const slices = [];

    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        slices.push({
          x: column === 0 ? 0 : column === 1 ? size : width - size,
          y: row === 0 ? 0 : row === 1 ? size : height - size,
          width: column === 1 ? width - size * 2 : size,
          height: row === 1 ? height - size * 2 : size,
        });
      }
    }

    return slices;
  }
}
