/**
 * The mouse cursor.
 *
 * A cursor has no document of its own: it is a sprite sequence under
 * `Interface/Mouse Cursors/`, so the sprite manifest is what says which ones
 * exist and the sequence is what says where the tip of the arrow is. The
 * default arrow is the one sequence outside the folder (`Interface/MouseCursor`),
 * and a game type points at one of the others by its path.
 *
 * ```js
 * const cursors = await game.cursors();
 *
 * cursors.get('Pointer').hotspot;  // { x: 6, y: 0 }
 * cursors.default.name;            // 'MouseCursor'
 * ```
 *
 * @module game/Cursor
 */

/**
 * The prefix the sprite manifest puts in front of a cursor.
 *
 * @type {string}
 */
export const CURSOR_PREFIX = 'Interface/Mouse Cursors/';

/**
 * The arrow the game falls back to, which is the one sequence outside
 * {@link CURSOR_PREFIX}.
 *
 * @type {string}
 */
const DEFAULT_CURSOR = 'Interface/MouseCursor';

/**
 * One cursor.
 */
export class Cursor {
  /**
   * @param {string} name Name the game shows, without the folder.
   * @param {object} [options] Cursor options.
   * @param {string} [options.sprite] Key of the sequence in the sprite manifest.
   * @param {SpriteEntry} [options.sequence] Parsed `.Sequence` document.
   */
  constructor(name, options = {}) {
    /** Name the game shows. */
    this.name = name;
    /** Key of the sequence in the sprite manifest. */
    this.sprite = options.sprite ?? `${CURSOR_PREFIX}${name}`;
    /** Parsed sequence, when the caller had the document at hand. */
    this.sequence = options.sequence;
  }

  /**
   * Reads a cursor from the key of the sprite manifest.
   *
   * @param {unknown} key Key as it appears in the sprite manifest.
   * @param {SpriteEntry} [sequence] Parsed `.Sequence` document.
   * @returns {Cursor | undefined} The cursor, when the key is one.
   */
  static from(key, sequence) {
    if (typeof key !== 'string') return undefined;

    if (key === DEFAULT_CURSOR) {
      return new Cursor('MouseCursor', { sprite: key, sequence });
    }

    if (!key.startsWith(CURSOR_PREFIX)) return undefined;

    const name = key.slice(CURSOR_PREFIX.length).trim();

    // A cursor is one level deep: a nested key is another folder that happens
    // to live under the cursors, not a cursor with a slash in its name.
    if (name.length === 0 || name.includes('/')) return undefined;

    return new Cursor(name, { sprite: key, sequence });
  }

  /**
   * Where the image of the cursor is, relative to the root of the dump.
   *
   * The sequence is the document that names the PNG, so it wins when the
   * caller read it; the path is derived from the sprite key otherwise, which
   * is what the sprite manifest would have said.
   *
   * @returns {string} A POSIX path below the dump root.
   */
  get url() {
    return String(this.sequence?.url ?? `assets/sprites/Resources/${this.sprite}.png`);
  }

  /**
   * The frames of the sequence, in sheet order.
   *
   * @returns {Array<{ x: number; y: number; width: number; height: number; offsetX: number; offsetY: number }>}
   *   The source rectangle of each frame and where its upper-left corner sits
   *   relative to the hot spot.
   */
  get frames() {
    const sequence = /** @type {Partial<SpriteSequence>} */ (
      this.sequence?.metadata?.CSequence ?? {}
    );
    const list = this.sequence?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];

    if (list === undefined || list === null) return [];

    const raw = (Array.isArray(list) ? list : [list]).filter(
      (frame) => frame !== null && typeof frame === 'object',
    );
    const useEvery = Math.max(1, Math.floor(Number(sequence['Use Every'] ?? 1)) || 1);
    const frames = raw.filter((_, index) => index % useEvery === 0);

    if (Number(sequence['Always Include Last Frame'] ?? 0) !== 0 && raw.length > 0) {
      if ((raw.length - 1) % useEvery !== 0) frames.push(raw[raw.length - 1]);
    }

    const centerHotSpot = Number(sequence['Center Hot Spot'] ?? 0) !== 0;

    return frames.map((frame) => {
      const left = Number(frame.Left ?? 0);
      const top = Number(frame.Top ?? 0);
      const width = Number(frame.Right ?? 0) - left;
      const height = Number(frame.Bottom ?? 0) - top;

      return {
        x: left,
        y: top,
        width,
        height,
        offsetX: Number(frame.UpperLeftXOffset ?? (centerHotSpot ? -width / 2 : 0)),
        offsetY: Number(frame.UpperLeftYOffset ?? (centerHotSpot ? -height / 2 : 0)),
      };
    });
  }

  /**
   * Size of one frame, in pixels.
   *
   * @returns {{ width: number; height: number }} The size, zeroed when the
   *   sequence was not read.
   */
  get size() {
    const [frame] = this.frames;

    return frame === undefined
      ? { width: 0, height: 0 }
      : { width: frame.width, height: frame.height };
  }

  /**
   * The point of the image the pointer is, relative to its upper-left corner.
   *
   * The sequence stores it the other way around: the offset of the upper-left
   * corner from the hot spot, which is why a pointer is `{ x: 6, y: 0 }` and
   * not `{ x: -6, y: 0 }`.
   *
   * @returns {{ x: number; y: number }} The hot spot, in pixels.
   */
  get hotspot() {
    const [frame] = this.frames;

    if (frame === undefined) return { x: 0, y: 0 };

    // `0 - x` and not `-x`: a hot spot of `-0` is not `0` to `Object.is`,
    // and it is printed as `-0` by every console.
    return { x: 0 - frame.offsetX, y: 0 - frame.offsetY };
  }

  /**
   * Frames per second the sequence plays at.
   *
   * @returns {number} The speed, or `0` when the sequence was not read.
   */
  get fps() {
    const metadata = this.sequence?.metadata;
    const values = [
      metadata?.CSequence?.['Frames Per Second'],
      metadata?.CSequenceFrameInfoList?.FPS,
    ];
    const useEvery = Math.max(1, Math.floor(Number(metadata?.CSequence?.['Use Every'] ?? 1)) || 1);

    for (const value of values) {
      const fps = Number(value);

      if (Number.isFinite(fps) && fps > 0) return fps / useEvery;
    }

    return 0;
  }

  /**
   * `CSequenceFrameInfoList.WasRLE`.
   *
   * @returns {boolean} Whether the sequence was RLE encoded.
   */
  get wasRLE() {
    return Number(this.sequence?.metadata?.CSequenceFrameInfoList?.WasRLE ?? 0) !== 0;
  }

  /**
   * `CSequenceFrameInfoList.Flags`.
   *
   * @returns {number} The frame-list flags.
   */
  get flags() {
    return Number(this.sequence?.metadata?.CSequenceFrameInfoList?.Flags ?? 0);
  }

  /**
   * `CSequenceFrameInfoList.BlitType`.
   *
   * @returns {number} The frame-list blit type.
   */
  get blitType() {
    return Number(this.sequence?.metadata?.CSequenceFrameInfoList?.BlitType ?? 0);
  }

  /**
   * Source codec settings from `CSequence`, mirroring `SpriteSequence.codec`.
   *
   * @returns {{ blitType: string; blendedWithBlack: boolean; cropColor0: boolean; use8BitAlpha: boolean; runLengthEncode: boolean; doDither: boolean; lossLess2: boolean; jpegQuality: number }} The codec.
   */
  get codec() {
    const sequence = /** @type {Partial<SpriteSequence>} */ (
      this.sequence?.metadata?.CSequence ?? {}
    );

    return {
      blitType: String(sequence['Blit Type'] ?? ''),
      blendedWithBlack: Number(sequence['Blended With Black'] ?? 0) !== 0,
      cropColor0: Number(sequence['Crop Clor 0'] ?? 0) !== 0,
      use8BitAlpha: Number(sequence['Use 8 Bit Alpha'] ?? 0) !== 0,
      runLengthEncode: Number(sequence['Run Length Encode'] ?? 0) !== 0,
      doDither: Number(sequence['Do Dither'] ?? 0) !== 0,
      lossLess2: Number(sequence['Loss Less 2'] ?? 0) !== 0,
      jpegQuality: Number(sequence['JPEG Quality 2'] ?? 0),
    };
  }

  /**
   * `CSequence.Dynamic Properties.Sequence of Coordinates`.
   *
   * @returns {Array<{ x: number; y: number }>} The coordinates, in document order.
   */
  get coordinates() {
    const raw =
      this.sequence?.metadata?.CSequence?.['Dynamic Properties']?.['Sequence of Coordinates']
        ?.Coordinates?.Coordinate;
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    const coordinates = [];

    for (const point of list) {
      if (!Array.isArray(point) || point.length < 2) continue;

      const x = Number(point[0]);
      const y = Number(point[1]);

      if (Number.isFinite(x) && Number.isFinite(y)) coordinates.push({ x, y });
    }

    return coordinates;
  }

  /**
   * `CSequenceFrameInfoList.Frame Infos.Item Count`.
   *
   * @returns {number} The declared frame count.
   */
  get declaredFrameCount() {
    const frames = this.sequence?.metadata?.CSequenceFrameInfoList?.['Frame Infos'];
    const raw = frames?.['Frame Info'];
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];

    return Number(frames?.['Item Count'] ?? list.length);
  }

  /**
   * Whether the cursor animates.
   *
   * @returns {boolean} `true` when the sequence has more than one frame.
   */
  get animated() {
    return this.frames.length > 1;
  }

  /**
   * The frame the cursor shows after `elapsed` seconds.
   *
   * @param {number} elapsed Seconds since the cursor appeared.
   * @returns {number} The index of the frame, which loops.
   */
  frameAt(elapsed) {
    const count = this.frames.length;

    if (count < 2 || this.fps <= 0) return 0;

    return Math.floor(Math.max(0, elapsed) * this.fps) % count;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Cursor(${this.name})`;
  }
}

/**
 * Every cursor the dump holds.
 */
export class CursorCatalogue {
  /**
   * @param {Iterable<Cursor>} [cursors] Cursors to start with.
   */
  constructor(cursors = []) {
    /** Cursors, keyed by name. */
    this.byName = new Map();

    for (const cursor of cursors) this.add(cursor);
  }

  /**
   * Reads the catalogue out of the sprite manifest.
   *
   * @param {Iterable<string>} keys Keys of the sprite manifest.
   * @param {Map<string, SpriteEntry>} [sequences] Parsed sequence
   *   documents, keyed like the manifest, for the callers that read them.
   * @returns {CursorCatalogue} The catalogue.
   */
  static from(keys, sequences = new Map()) {
    const catalogue = new CursorCatalogue();

    for (const key of keys) {
      const cursor = Cursor.from(key, sequences.get(key));
      if (cursor !== undefined) catalogue.add(cursor);
    }

    return catalogue;
  }

  /**
   * Adds a cursor.
   *
   * @param {Cursor} cursor Cursor to add.
   * @returns {this} The catalogue, for chaining.
   */
  add(cursor) {
    this.byName.set(cursor.name, cursor);

    return this;
  }

  /**
   * Looks a cursor up.
   *
   * @param {string} name Name the game shows, or its key in the sprite manifest.
   * @returns {Cursor | undefined} The cursor, when it exists.
   */
  get(name) {
    return this.byName.get(name) ?? this.all.find((cursor) => cursor.sprite === name);
  }

  /**
   * How many cursors the dump holds.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.byName.size;
  }

  /**
   * Every cursor, sorted by name.
   *
   * @returns {Cursor[]} The cursors.
   */
  get all() {
    return [...this.byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The arrow the game falls back to.
   *
   * @returns {Cursor | undefined} The default cursor, when the dump has one.
   */
  get default() {
    return this.get('MouseCursor');
  }
}
