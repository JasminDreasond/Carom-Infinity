/**
 * The responsive main menu API for `.red` mods.
 *
 * The original game's `Resources/Interface/**` files are intentionally
 * blocked: the client owns the main menu and exposes a versioned manifest
 * instead. A mod can ship `UI/menu.json` with a background, a frame, a font
 * and CSS custom property overrides from `src/web/sass/_variables.scss`:
 *
 * ```json
 * {
 *   "version": 1,
 *   "background": "background.png",
 *   "frame": "frame.png",
 *   "font": "Fonts/InfinityMainMenu",
 *   "variables": {
 *     "--menu-accent": "#7fe9ff",
 *     "--menu-panel": "rgba(8, 32, 46, 0.9)",
 *     "--color-accent": "#c0392b"
 *   }
 * }
 * ```
 *
 * `colors` remains available as a shorthand for the five `--menu-*` tokens
 * (`accent`, `panel`, `panelBorder`, `text` and `muted`). Every colour key is
 * validated against the variables declared in `src/web/sass/_variables.scss`.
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

/** Legacy colour shorthand accepted from `UI/menu.json`. */
export const MOD_UI_MENU_COLORS = Object.freeze({
  accent: '--menu-accent',
  panel: '--menu-panel',
  panelBorder: '--menu-panel-border',
  text: '--menu-text',
  muted: '--menu-muted',
});

/** @type {readonly (keyof ModUiColors)[]} */
const COLOR_KEYS = ['accent', 'panel', 'panelBorder', 'text', 'muted'];

/**
 * CSS custom properties declared in `src/web/sass/_variables.scss` that a mod
 * may override through `UI/menu.json`.
 *
 * Keep this list in sync with `_variables.scss`; `test/mods-overlay.mjs` fails
 * when the two drift apart.
 *
 * @type {readonly string[]}
 */
export const MOD_UI_VARIABLES = Object.freeze([
  '--color-black',
  '--color-white',
  '--color-foreground',
  '--color-accent',
  '--color-accent-bright',
  '--color-danger',
  '--color-danger-soft',
  '--color-danger-soft-alt',
  '--color-danger-soft-2',
  '--color-danger-light',
  '--color-danger-lighter',
  '--color-danger-pale',
  '--color-danger-pale-strong',
  '--color-warning',
  '--color-warning-light',
  '--color-warning-text',
  '--color-warning-text-strong',
  '--color-success',
  '--color-success-light',
  '--color-cyan-soft',
  '--color-surface-dark',
  '--color-surface-darker',
  '--color-surface-panel',
  '--color-surface-crash',
  '--menu-accent',
  '--menu-panel',
  '--menu-panel-border',
  '--menu-text',
  '--menu-muted',
  '--color-cyan-rgb',
  '--color-sky-rgb',
  '--color-blue-rgb',
  '--color-blue-bright-rgb',
  '--color-aqua-rgb',
  '--color-cyan-soft-rgb',
  '--color-ice-rgb',
  '--color-panel-rgb',
  '--color-panel-deep-rgb',
  '--color-panel-mid-rgb',
  '--color-surface-rgb',
  '--color-muted-blue-rgb',
  '--color-teal-rgb',
  '--color-navy-rgb',
  '--color-black-rgb',
  '--color-white-rgb',
  '--color-foreground-rgb',
  '--color-accent-rgb',
  '--color-danger-rgb',
  '--color-danger-soft-rgb',
  '--color-warning-rgb',
  '--color-amber-rgb',
  '--color-gold-rgb',
  '--color-orange-rgb',
  '--color-brown-rgb',
]);

/** @type {ReadonlySet<string>} */
const ALLOWED_VARIABLES = new Set(MOD_UI_VARIABLES);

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
 * One positioned element of the main menu, in the original 800x600 frame.
 *
 * @typedef {object} ModUiBox
 * @property {number} [x]
 * @property {number} [y]
 * @property {number} [width]
 * @property {number} [height]
 * @property {boolean} [hidden]
 * @property {number} [opacity]
 * @property {number} [rotate]
 * @property {number} [scale]
 * @property {string} [id]
 * @property {string} [option]
 * @property {string} [label]
 * @property {string} [title]
 * @property {string} [toolTip]
 * @property {boolean} [sizeAutomatically]
 */

/**
 * Full layout override for the main menu.
 *
 * `ships` and `balls` replace the slots read from the dump when present, so a
 * mod can reorder, move, hide or add slots. `buttons` overrides existing
 * buttons by id (`Continue`, `Stop`, `select`, `multiplayer`, `options`, …).
 *
 * @typedef {object} ModUiLayout
 * @property {ModUiBox[]} [ships]
 * @property {ModUiBox[]} [balls]
 * @property {ModUiBox} [shipPreview]
 * @property {ModUiBox} [ballPreview]
 * @property {Record<string, ModUiBox>} [buttons]
 */

/**
 * Reads a finite number.
 *
 * @param {unknown} value Raw value.
 * @returns {number | undefined} The number, when finite.
 */
function readNumber(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * Reads a non-empty string.
 *
 * @param {unknown} value Raw value.
 * @returns {string | undefined} The trimmed string, when present.
 */
function readText(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text.length > 0 ? text : undefined;
}

/**
 * Reads one positioned element of `UI/menu.json`.
 *
 * @param {unknown} value Raw value.
 * @returns {ModUiBox | undefined} The validated box, when it has at least one field.
 */
function readBox(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const source = /** @type {Record<string, unknown>} */ (value);
  /** @type {ModUiBox} */
  const box = {};

  for (const key of /** @type {const} */ (['x', 'y', 'width', 'height', 'rotate', 'scale'])) {
    const number = readNumber(source[key]);

    if (number !== undefined) box[key] = number;
  }

  if (box.width !== undefined && box.width < 0) delete box.width;
  if (box.height !== undefined && box.height < 0) delete box.height;
  if (box.scale !== undefined && box.scale <= 0) delete box.scale;

  const opacity = readNumber(source.opacity);

  if (opacity !== undefined) box.opacity = Math.min(1, Math.max(0, opacity));
  if (typeof source.hidden === 'boolean') box.hidden = source.hidden;
  if (typeof source.sizeAutomatically === 'boolean') {
    box.sizeAutomatically = source.sizeAutomatically;
  }

  for (const key of /** @type {const} */ (['id', 'option', 'label', 'title', 'toolTip'])) {
    const text = readText(source[key]);

    if (text !== undefined) box[key] = text;
  }

  return Object.keys(box).length > 0 ? box : undefined;
}

/**
 * Reads one slot list (`ships` or `balls`). A string is accepted as shorthand
 * for `{ "option": "..." }`.
 *
 * @param {unknown} value Raw value.
 * @returns {ModUiBox[] | undefined} The validated slots.
 */
function readSlots(value) {
  if (!Array.isArray(value)) return undefined;

  const slots = [];

  for (const entry of value) {
    if (typeof entry === 'string') {
      const option = readText(entry);

      if (option !== undefined) slots.push({ option });
      continue;
    }

    const box = readBox(entry);

    if (box !== undefined) slots.push(box);
  }

  return slots;
}

/**
 * Reads the optional `layout` section of `UI/menu.json`.
 *
 * @param {unknown} value Raw value.
 * @returns {ModUiLayout} The validated layout.
 */
function readLayout(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};

  const source = /** @type {Record<string, unknown>} */ (value);
  /** @type {ModUiLayout} */
  const layout = {};

  for (const key of /** @type {const} */ (['ships', 'balls'])) {
    const slots = readSlots(source[key]);

    if (slots !== undefined) layout[key] = slots;
  }

  for (const key of /** @type {const} */ (['shipPreview', 'ballPreview'])) {
    const box = readBox(source[key]);

    if (box !== undefined) layout[key] = box;
  }

  if (
    source.buttons !== null &&
    typeof source.buttons === 'object' &&
    !Array.isArray(source.buttons)
  ) {
    /** @type {Record<string, ModUiBox>} */
    const buttons = {};

    for (const [id, raw] of Object.entries(source.buttons)) {
      const box = readBox(raw);

      if (box !== undefined) buttons[id] = box;
    }

    if (Object.keys(buttons).length > 0) layout.buttons = buttons;
  }

  return layout;
}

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
   * @param {ModUiColors} [options.colors] Legacy colour shorthand.
   * @param {Record<string, string>} [options.variables] CSS custom property overrides from `_variables.scss`.
   * @param {ModUiLayout} [options.layout] Layout overrides.
   */
  constructor({ background, frame, font, colors = {}, variables = {}, layout = {} } = {}) {
    /** Main menu background image, when the mod provides one. */
    this.background = background;
    /** Main menu frame image, when the mod provides one. */
    this.frame = frame;
    /** `CFont` key used by the menu, when present. */
    this.font = font;
    /** Validated CSS custom property overrides keyed by `_variables.scss` name. */
    this.variables = variables;
    /** Legacy colour shorthand derived from the `--menu-*` overrides. */
    this.colors = colors;
    /** Validated layout overrides (slots, previews and buttons). */
    this.layout = layout;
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
      Object.keys(this.variables).length === 0 &&
      Object.keys(this.colors).length === 0 &&
      Object.keys(this.layout).length === 0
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

    /** @type {Record<string, string>} */
    const variables = {};

    if (manifest.colors !== null && typeof manifest.colors === 'object') {
      const rawColors = /** @type {Record<string, unknown>} */ (manifest.colors);

      for (const key of COLOR_KEYS) {
        const color = readColor(rawColors[key]);

        if (color !== undefined) variables[MOD_UI_MENU_COLORS[key]] = color;
      }
    }

    if (
      manifest.variables !== null &&
      typeof manifest.variables === 'object' &&
      !Array.isArray(manifest.variables)
    ) {
      for (const [name, value] of Object.entries(manifest.variables)) {
        if (!ALLOWED_VARIABLES.has(name)) continue;

        const color = readColor(value);

        if (color !== undefined) variables[name] = color;
      }
    }

    /** @type {ModUiColors} */
    const colors = {};

    for (const key of COLOR_KEYS) {
      const value = variables[MOD_UI_MENU_COLORS[key]];

      if (value !== undefined) colors[key] = value;
    }

    const [background, frame] = await Promise.all([
      readImage(source, manifest.background),
      readImage(source, manifest.frame),
    ]);
    const font =
      typeof manifest.font === 'string' && manifest.font.trim().length > 0
        ? manifest.font.trim()
        : undefined;
    const layout = readLayout(manifest.layout);

    return new ModUi({ background, frame, font, colors, variables, layout });
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `ModUi(${this.background?.path ?? 'default'}, ${Object.keys(this.variables).length} variable(s))`;
  }
}
