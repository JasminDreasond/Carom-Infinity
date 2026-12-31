import { storage } from '#api/storage.platform';

/**
 * What the game remembers between sessions.
 *
 * The retail game keeps this in the registry; the dump has no place for it, so
 * the API keeps it next to the save it belongs to: a JSON file on a server, a
 * `localStorage` entry in a tab (see [`storage.platform`](storage.platform.js)).
 *
 * ```js
 * const settings = await Settings.open('save/settings.json');
 *
 * settings.set('music', 0.5);
 * settings.get('music');        // 0.5
 * settings.get('nope', 1);      // 1
 * await settings.save();
 * ```
 *
 * @module api/Settings
 */

/**
 * The settings the game has, and what they default to.
 *
 * A setting the player never touched is not written, so the defaults are the
 * contract: changing one changes the game for everybody who never opened the
 * menu.
 *
 * @type {Readonly<Record<string, number | boolean | string>>}
 */
export const DEFAULTS = Object.freeze({
  /** Master volume, `0` to `1`. */
  music: 0.7,
  /** Music played on the main menu, as an audio manifest key. */
  menuMusic: 'Music/Theme',
  /** Whether the main menu picks a random track on every load. */
  menuMusicShuffle: false,
  /** JSON array with the file names of the disabled `.red` mods. */
  disabledMods: '[]',
  /** JSON array with the load order of the installed `.red` mods. */
  modOrder: '[]',
  /** JSON array of track values shuffle may pick; empty means every track. */
  menuMusicShuffleTracks: '',
  /** Sound-effect volume, `0` to `1`. */
  sound: 0.9,
  /** Whether the music plays at all. */
  musicEnabled: true,
  /** Whether the effects play at all. */
  soundEnabled: true,
  /** Whether the editor draws the rotate and scale handles. */
  showHandles: true,
  /** Whether a brick snaps to the grid in the editor. */
  snapToGrid: true,
  /** Difficulty the game starts on. */
  difficulty: 2,
  /** Interface language. English is the default and the fallback. */
  language: 'en',
  /** Whether the game shows the tutorial pages. */
  showTutorials: true,
  /** Whether the HUD shows the ball trail. */
  ballTrail: true,
  /** Control scheme selected in the Options screen. */
  controlScheme: '',
  /** TinyGamepad input mode: `both`, `keyboard-only` or `gamepad-only`. */
  gamepadInputMode: 'both',
  /** Whether TinyGamepad listens to mouse buttons and movement. */
  gamepadAllowMouse: true,
  /** Analog dead zone, from `0` to `1`. */
  gamepadDeadZone: 0.15,
  /** Analog axis activation threshold, from `0` to `1`. */
  gamepadAxisSensitivity: 0.3,
  /** Milliseconds allowed between combo inputs. */
  gamepadTimeoutComboKeys: 500,
  /** Optional gamepad ID filter; empty accepts any device. */
  gamepadExpectedId: '',
  /** Comma-separated gamepad IDs to ignore. */
  gamepadIgnoreIds: '',
  /** Mouse button mapped to shooting; empty disables the binding. */
  gamepadMouseShoot: 'Mouse0',
  /** Mouse button mapped to pulling the ball; empty disables the binding. */
  gamepadMousePull: 'Mouse2',
  /** JSON overrides for every action/device binding. */
  gamepadBindings: '',
});

/**
 * The settings of one installation.
 */
export class Settings {
  /**
   * @param {string | undefined} path Where to save, or `undefined` to stay in memory.
   * @param {Record<string, unknown>} [values] Values that override the defaults.
   */
  constructor(path, values = {}) {
    /** Where to save, or `undefined` to stay in memory. */
    this.path = path;
    /** Values that override the defaults. */
    this.values = { ...values };
  }

  /**
   * Reads the settings, or starts from the defaults.
   *
   * @param {string} [path] Document to read; `undefined` keeps them in memory.
   * @returns {Promise<Settings>} The settings.
   */
  static async open(path) {
    if (path === undefined) return new Settings(path);

    const parsed = await storage.read(path);

    return new Settings(
      path,
      parsed !== null && typeof parsed === 'object'
        ? /** @type {Record<string, unknown>} */ (parsed)
        : {},
    );
  }

  /**
   * Reads a setting.
   *
   * @template {keyof typeof DEFAULTS} K
   * @param {K} name Setting to read.
   * @param {unknown} [fallback] Value used when the setting is unknown.
   * @returns {unknown} The value.
   */
  get(name, fallback) {
    if (name in this.values) return this.values[name];
    if (name in DEFAULTS) return DEFAULTS[name];

    return fallback;
  }

  /**
   * Writes a setting.
   *
   * @param {string} name Setting to write.
   * @param {unknown} value New value.
   * @returns {this} The settings, for chaining.
   */
  set(name, value) {
    this.values[name] = value;

    return this;
  }

  /**
   * Puts a setting back to its default.
   *
   * @param {string} name Setting to reset.
   * @returns {boolean} `true` when it was set.
   */
  reset(name) {
    return delete this.values[name];
  }

  /**
   * Writes the settings.
   *
   * @returns {boolean} `true` when the document was written.
   */
  save() {
    if (this.path === undefined) return false;

    return storage.write(this.path, this.values);
  }

  /**
   * Every setting, defaults included.
   *
   * @returns {Record<string, unknown>} The values.
   */
  toJSON() {
    return { ...DEFAULTS, ...this.values };
  }
}
