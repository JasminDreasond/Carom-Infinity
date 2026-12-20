import { MusicMixerData } from '#data/Music.js';
import { Random } from '#data/Random.js';

/**
 * What moves behind the bricks.
 *
 * A `CBackgroundDefinition` is the `.Background` file of an environment: three
 * parallax layers of still images, plus the sprites that drift across them
 * (asteroids, fish, seaweed, smoke) and the music the environment mixes.
 *
 * ```js
 * const background = Background.from(raw);
 * background.layer('Background Sprites'); // 'Environments/Space/Space Background'
 * background.spawn(random);               // the sprites to draw this frame
 * ```
 *
 * The sprite AIs are `CSpriteAI` and its three subclasses; they only differ in
 * how they pick a direction, so they share one class here.
 *
 * @module game/Background
 */

/**
 * The three parallax layers, back to front.
 *
 * @type {readonly string[]}
 */
export const LAYERS = Object.freeze([
  'WayBackground Sprites',
  'Background Sprites',
  'Midground Sprites',
]);

/**
 * One sprite the background can spawn.
 *
 * @typedef {object} BackgroundSprite
 * @property {string} sequence Sprite sequence to draw.
 * @property {string} layer Layer it belongs to.
 * @property {number} count How many the generator keeps alive.
 * @property {string} ai `CSpriteAI` subclass that moves it.
 * @property {{ min: number; max: number }} speed Speed range, in pixels per second.
 * @property {{ min: number; max: number }} angle Direction range, in radians.
 */

/**
 * The background of an environment.
 */
export class Background {
  /**
   * @param {Record<string, any>} [raw] Parsed `CBackgroundDefinition` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads a background.
   *
   * @param {unknown} raw Parsed `CBackgroundDefinition` node.
   * @returns {Background} The background.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Background();

    return new Background(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * The still image of a layer.
   *
   * @param {string} name Layer name, e.g. `Background Sprites`.
   * @returns {string | undefined} Path below `Resources/`, or `undefined`.
   */
  layer(name) {
    const key = name.replace(/ Sprites$/, ' Image');
    const value = this.raw[key] ?? this.raw[`${name} Image`];

    if (typeof value !== 'string' || value.length === 0 || value === '!None') return undefined;

    return value;
  }

  /**
   * Whether the background draws the scoreboard.
   *
   * @returns {boolean} `true` when the HUD is visible.
   */
  get showsScoreboard() {
    return Number(this.raw['Show Scoreboard'] ?? 1) !== 0;
  }

  /**
   * Whether the background draws shadows behind the bricks.
   *
   * @returns {boolean} `true` when shadows are on.
   */
  get drawsShadows() {
    return Number(this.raw['Draw Shadows'] ?? 0) !== 0;
  }

  /**
   * Offset of the shadow, in pixels.
   *
   * @returns {{ x: number; y: number }} The offset.
   */
  get shadowOffset() {
    const value = this.raw['Shadow Offset'];

    return { x: Number(value?.[0] ?? 0), y: Number(value?.[1] ?? 0) };
  }

  /**
   * The sprites that drift across the background.
   *
   * @returns {BackgroundSprite[]} The generators, in file order.
   */
  get generators() {
    const list = this.raw['Sprite Generators']?.['Array Item'];
    if (list === undefined) return [];

    return (Array.isArray(list) ? list : [list]).map((item) => {
      const type = item?.Type ?? {};
      const ai = Object.keys(type).find((key) => key.endsWith('AI')) ?? '';
      const node = type[ai] ?? {};

      return {
        sequence: String(node.Sequence ?? ''),
        layer: String(item?.Layer ?? ''),
        count: Number(item?.Count ?? 0),
        ai,
        speed: { min: Number(node['Min Speed'] ?? 0), max: Number(node['Max Speed'] ?? 0) },
        angle: { min: Number(node['Min Angle'] ?? 0), max: Number(node['Max Angle'] ?? 0) },
      };
    });
  }

  /**
   * The music the environment mixes.
   *
   * @returns {MusicMixerData} The tracks, or an empty mixer.
   */
  get music() {
    const raw = this.raw['Music Tracks'];
    if (raw === null || typeof raw !== 'object') return new MusicMixerData();

    return new MusicMixerData(
      [raw['Full Mix Song'], raw['Med Mix Song'], raw['Ambient Song']].filter(
        (track) => typeof track === 'string' && track.length > 0,
      ),
    );
  }

  /**
   * Picks a sprite for every generator.
   *
   * The caller draws one frame; the game re-rolls whenever a sprite leaves the
   * screen, which is why the speeds and angles are a range and not a value.
   *
   * @param {Random} random Generator to draw from.
   * @returns {Array<{ sequence: string; layer: string; speed: number; angle: number }>}
   *   One entry per sprite, with the speed and angle it was spawned with.
   */
  spawn(random) {
    /** @type {Array<{ sequence: string; layer: string; speed: number; angle: number }>} */
    const sprites = [];

    for (const generator of this.generators) {
      for (let index = 0; index < generator.count; index += 1) {
        sprites.push({
          sequence: generator.sequence,
          layer: generator.layer,
          speed: random.float(generator.speed.min, generator.speed.max),
          angle: random.float(generator.angle.min, generator.angle.max),
        });
      }
    }

    return sprites;
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Background(${this.generators.length} generator(s), ${this.drawsShadows ? 'shadows' : 'flat'})`;
  }
}
