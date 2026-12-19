/**
 * What the player sees around the playfield.
 *
 * The HUD is built out of overlays: a `CFrameOverlay` is a rectangle pinned to
 * an edge that draws a frame, a text or a button. The scoreboard, the rank
 * badge, the "level 3 of 12" label and the power-up timer are all the same
 * class with different options.
 *
 * ```js
 * const hud = Hud.from(raw);
 * hud.visible;               // false when the level hides the scoreboard
 * hud.overlaysOf('Text');    // every text overlay
 * ```
 *
 * @module game/Hud
 */

/**
 * The words the editor glues around an overlay class name.
 *
 * @type {readonly string[]}
 */
const NOISE = Object.freeze(['Overlay', 'Frame']);

/**
 * Reads the category of an overlay class.
 *
 * The editor names an overlay `<Category>Overlay`, sometimes nested, so the
 * category is whatever is left once the noise is peeled off:
 * `CFrameOverlayTextOverlay` is a `text`, `CWidgetFrameOverlayOverlay` is a
 * `widget`. Deriving it beats a table — the table is one more thing a mod can
 * make wrong.
 *
 * @param {string} name Class name, e.g. `CFrameOverlayTextOverlay`.
 * @returns {string} The category, lower-cased, or `'frame'` when the name
 *   carries no hint.
 */
export function overlayKind(name) {
  let stem = name.replace(/^C/, '');
  let changed = true;

  while (changed) {
    changed = false;

    for (const word of NOISE) {
      if (!stem.startsWith(word) || stem.length === word.length) continue;
      stem = stem.slice(word.length);
      changed = true;
    }

    for (const word of NOISE) {
      if (!stem.endsWith(word) || stem.length === word.length) continue;
      stem = stem.slice(0, -word.length);
      changed = true;
    }
  }

  // `CFrameOverlayFrameOverlay` and `CFrameOverlay` are the plain frame.
  return stem.length === 0 || stem === 'Overlay' ? 'frame' : stem.toLowerCase();
}

/**
 * One overlay of the HUD.
 */
export class Overlay {
  /**
   * @param {Record<string, any>} raw Parsed `CFrameOverlay*` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * What the overlay draws.
   *
   * @returns {string} The category, e.g. `text`, or `'frame'` for the plain one.
   */
  get kind() {
    return overlayKind(String(this.raw.__class__ ?? ''));
  }

  /**
   * Name the layout uses to place the overlay.
   *
   * @returns {string} The name, or an empty string.
   */
  get name() {
    return String(this.raw.Name ?? '');
  }

  /**
   * Whether the overlay is drawn.
   *
   * @returns {boolean} `true` unless the layout hides it.
   */
  get isVisible() {
    return Number(this.raw.Visible ?? 1) !== 0;
  }

  /**
   * Text the overlay draws, when it draws any.
   *
   * @returns {string} The text, or an empty string.
   */
  get text() {
    return String(this.raw.Text ?? '');
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Overlay(${this.kind}${this.name ? `: ${this.name}` : ''})`;
  }
}

/**
 * The HUD of a round.
 *
 * A level does not describe its HUD: the environment does, and the level only
 * decides whether the scoreboard is visible (`Show Scoreboard` in the
 * `.Background` file). The class is the reader for the layout files so a caller
 * can render the same HUD the game does.
 */
export class Hud {
  /**
   * @param {Record<string, any>} [raw] Parsed layout node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a layout.
   *
   * @param {unknown} raw Parsed layout node.
   * @returns {Hud} The HUD.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Hud();

    return new Hud(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * Every overlay of the layout, with the groups flattened.
   *
   * @returns {Overlay[]} The overlays, in draw order.
   */
  get overlays() {
    return flatten(this.raw.Overlays ?? this.raw.Overlay ?? this.raw);
  }

  /**
   * The overlays of one kind.
   *
   * @param {string} kind Kind to keep, e.g. `'text'`.
   * @returns {Overlay[]} The overlays, in draw order.
   */
  overlaysOf(kind) {
    return this.overlays.filter((overlay) => overlay.kind === kind);
  }

  /**
   * The overlay with a given name.
   *
   * @param {string} name Name to look for.
   * @returns {Overlay | undefined} The overlay, when it exists.
   */
  find(name) {
    return this.overlays.find((overlay) => overlay.name === name);
  }

  /**
   * Whether the layout draws anything.
   *
   * @returns {boolean} `true` when there is no overlay.
   */
  get isEmpty() {
    return this.overlays.length === 0;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Hud(${this.overlays.length} overlay(s))`;
  }
}

/**
 * Flattens the overlay tree.
 *
 * @param {unknown} node Node to flatten.
 * @returns {Overlay[]} The overlays, in draw order.
 */
function flatten(node) {
  if (node === null || typeof node !== 'object') return [];

  if (Array.isArray(node)) return node.flatMap((item) => flatten(item));

  const value = /** @type {Record<string, any>} */ (node);

  // A layout nests its children under `Overlays`, `Overlay` or a numbered key.
  for (const key of ['Overlays', 'Overlay', 'Items', 'Children']) {
    if (value[key] !== undefined) return flatten(value[key]);
  }

  // A leaf is anything that names a class the HUD knows.
  if (typeof value.__class__ === 'string' && value.__class__.endsWith('Overlay')) {
    return [new Overlay(value)];
  }

  // Otherwise it is a container: recurse into the objects it holds.
  return Object.values(value).flatMap((child) =>
    child !== null && typeof child === 'object' ? flatten(child) : [],
  );
}
