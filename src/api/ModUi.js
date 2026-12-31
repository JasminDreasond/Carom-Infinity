/**
 * The responsive main menu API for `.red` mods.
 *
 * The original game's `Resources/Interface/**` files are intentionally
 * blocked: the client owns the main menu and exposes a versioned manifest
 * instead. A mod can ship `UI/menu.json` with a background, a frame, a font
 * and a small colour palette:
 *
 * ```json
 * {
 *   "version": 1,
 *   "background": "background.png",
 *   "frame": "frame.png",
 *   "font": "Fonts/InfinityMainMenu",
 *   "colors": {
 *     "accent": "#7fe9ff",
 *     "panel": "rgba(8, 32, 46, 0.9)",
 *     "panelBorder": "rgba(98, 219, 255, 0.42)",
 *     "text": "#e9fbff",
 *     "muted": "rgba(233, 251, 255, 0.72)"
 *   }
 * }
 * ```
 *
 * Image paths are relative to `UI/`. Unknown fields and unsupported versions
 * are ignored so the manifest can grow without breaking older clients.
 *
 * @module api/ModUi
 */

/** Version of the `UI/menu.json` manifest understood by this client. */
export const MOD_UI_VERSION = 1;

/** Path of the optional manifest inside the dump overlay. */
export const MOD_UI_MANIFEST = 'ui/menu.json';

/** Image extensions the menu can display. */
const IMAGE_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
});

/** Colour keys accepted from `UI/menu.json`. */
/** @type {readonly (keyof ModUiColors)[]} */
const COLOR_KEYS = Object.freeze(['accent', 'panel', 'panelBorder', 'text', 'muted']);

/**
 * One image contributed by a mod menu theme.
 *
 * @typedef {object} ModUiImage
 * @property {string} path Path inside the dump overlay.
 * @property {string} mime MIME type of the image.
 * @property {Uint8Array} data Image bytes.
 */

/**
 * A validated colour palette from `UI/menu.json`.
 *
 * @typedef {Partial<Record<'accent' | 'panel' | 'panelBorder' | 'text' | 'muted', string>>} ModUiColors
 */

/**
 * A small CSS colour allow-list: hex, rgb(a), hsl(a) and simple keywords.
 *
 * @param {unknown} value Raw colour.
 * @returns {string | undefined} The colour, when it is safe to set as a CSS custom property.
 */
function readColor(value) {
  if (typeof value !== 'string') return undefined;

  const color = value.trim();

  if (
    /^#[\da-f]{3,8}$/i.test(color) ||
    /^(?:rgb|hsl)a?\([\d\s.,%/+-]+\)$/i.test(color) ||
    /^[a-z]+$/i.test(color)
  ) {
    return color;
  }

  return undefined;
}

/**
 * Returns the MIME type of an image, or `undefined` when it is not one.
 *
 * @param {string} path Path inside the archive.
 * @returns {string | undefined} MIME type.
 */
function imageMime(path) {
  const dot = path.lastIndexOf('.');

  return dot === -1
    ? undefined
    : IMAGE_MIME[/** @type {keyof typeof IMAGE_MIME} */ (path.slice(dot).toLowerCase())];
}

/**
 * Normalises a relative asset path, rejecting anything that could escape `ui/`.
 *
 * @param {unknown} value Raw manifest value.
 * @returns {string | undefined} Safe relative path, when valid.
 */
function readRelativePath(value) {
  if (typeof value !== 'string') return undefined;

  const normalized = value.replace(/\\/g, '/').replace(/^\/+/, '').trim();

  if (normalized.length === 0 || normalized.includes('\0')) return undefined;

  const parts = normalized.split('/').filter((part) => part.length > 0 && part !== '.');

  if (parts.length === 0 || parts.includes('..')) return undefined;

  return parts.join('/');
}

/**
 * Reads one image from the overlay.
 *
 * @param {{ read: (path: string) => Promise<Uint8Array> }} source Dump-like reader.
 * @param {unknown} value Raw manifest value.
 * @returns {Promise<ModUiImage | undefined>} The image, when present.
 */
async function readImage(source, value) {
  const relative = readRelativePath(value);

  if (relative === undefined) return undefined;

  const path = `ui/${relative}`;
  const mime = imageMime(relative);

  if (mime === undefined) return undefined;

  try {
    const data = await source.read(path);

    return { path, mime, data: new Uint8Array(data) };
  } catch {
    return undefined;
  }
}

/**
 * The main menu theme contributed by the enabled mods.
 */
export class ModUi {
  /**
   * @param {object} [options] Theme values.
   * @param {ModUiImage} [options.background] Main menu background.
   * @param {ModUiImage} [options.frame] Main menu frame.
   * @param {string} [options.font] `CFont` key used by the menu.
   * @param {ModUiColors} [options.colors] CSS colour overrides.
   */
  constructor({ background, frame, font, colors = {} } = {}) {
    /** Main menu background image, when the mod provides one. */
    this.background = background;
    /** Main menu frame image, when the mod provides one. */
    this.frame = frame;
    /** `CFont` key used by the menu, when present. */
    this.font = font;
    /** Validated CSS colour overrides. */
    this.colors = colors;
  }

  /**
   * Whether the mod did not customise the menu.
   *
   * @returns {boolean} `true` when there is nothing to apply.
   */
  get isEmpty() {
    return (
      this.background === undefined &&
      this.frame === undefined &&
      this.font === undefined &&
      Object.keys(this.colors).length === 0
    );
  }

  /**
   * Reads `UI/menu.json` from a dump-like source.
   *
   * @param {{ read: (path: string) => Promise<Uint8Array> }} source Dump-like reader.
   * @returns {Promise<ModUi>} The theme, empty when no mod provides one.
   */
  static async from(source) {
    let raw;

    try {
      raw = JSON.parse(new TextDecoder().decode(await source.read(MOD_UI_MANIFEST)));
    } catch {
      return new ModUi();
    }

    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new ModUi();

    const manifest = /** @type {Record<string, unknown>} */ (raw);

    if (manifest.version !== MOD_UI_VERSION) return new ModUi();

    /** @type {ModUiColors} */
    const colors = {};

    if (manifest.colors !== null && typeof manifest.colors === 'object') {
      const rawColors = /** @type {Record<string, unknown>} */ (manifest.colors);

      for (const key of COLOR_KEYS) {
        const color = readColor(rawColors[key]);

        if (color !== undefined) colors[key] = color;
      }
    }

    const [background, frame] = await Promise.all([
      readImage(source, manifest.background),
      readImage(source, manifest.frame),
    ]);
    const font =
      typeof manifest.font === 'string' && manifest.font.trim().length > 0
        ? manifest.font.trim()
        : undefined;

    return new ModUi({ background, frame, font, colors });
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ModUi(${this.background?.path ?? 'default'}, ${Object.keys(this.colors).length} color(s))`;
  }
}
