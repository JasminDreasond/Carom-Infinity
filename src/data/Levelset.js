/**
 * The level set cache: `Levelsets.dat`.
 *
 * `Levelsets.dat` is a `CRoundSetInfoCache` that remembers the level sets the
 * game knows about and how many rounds each one has. It is the sibling of
 * `Stats.dat`, so it lives in the same `profile` manifest and is optional in
 * exactly the same way: an installation that was never played may not have one.
 *
 * ```js
 * const levelsets = LevelsetCatalogue.from(raw);
 *
 * levelsets.size;                         // 14
 * levelsets.get('1 Main 1 Ricochet Station')?.totalRounds; // 14
 * ```
 *
 * @module game/Levelset
 */

/**
 * One entry of `Levelsets.dat`.
 */
export class Levelset {
  /**
   * @param {Record<string, any>} [raw] Parsed `CRoundSetInfoCacheItem` node.
   */
  constructor(raw = {}) {
    /** Parsed node. */
    this.raw = raw;
  }

  /**
   * Reads one level set.
   *
   * @param {unknown} raw Parsed `CRoundSetInfoCacheItem` node.
   * @returns {Levelset} The level set.
   */
  static from(raw) {
    if (raw instanceof Levelset) return raw;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return new Levelset();

    return new Levelset(/** @type {Record<string, any>} */ (raw));
  }

  /**
   * File name of the level set, without extension.
   *
   * @returns {string} The file name.
   */
  get fileName() {
    return String(this.raw['File Name'] ?? '');
  }

  /**
   * Author of the level set.
   *
   * @returns {string} The author, or an empty string.
   */
  get author() {
    return String(this.raw.Author ?? '');
  }

  /**
   * Description shown by the level browser.
   *
   * @returns {string} The description, or an empty string.
   */
  get description() {
    return String(this.raw.Description ?? '');
  }

  /**
   * Number of rounds the level set has.
   *
   * @returns {number} The round count.
   */
  get totalRounds() {
    return Number(this.raw['Total Rounds In Set'] ?? 0);
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Levelset(${this.fileName || 'blank'}, ${this.totalRounds} round(s))`;
  }
}

/**
 * Every level set of `Levelsets.dat`, in file order.
 */
export class LevelsetCatalogue {
  /**
   * @param {Levelset[]} [items] Level sets, in file order.
   * @param {Record<string, any>} [raw] Original `CRoundSetInfoCache` root.
   */
  constructor(items = [], raw = undefined) {
    /** @type {Levelset[]} */
    this.items = items;
    /** Original root, kept so saving does not drop unknown fields. */
    this.raw = raw;
  }

  /**
   * Reads a `CRoundSetInfoCache` document.
   *
   * @param {unknown} raw Parsed `CRoundSetInfoCache` node.
   * @returns {LevelsetCatalogue} The catalogue, empty when `raw` is not a cache.
   */
  static from(raw) {
    if (raw instanceof LevelsetCatalogue) return raw;
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return new LevelsetCatalogue();
    }

    const root = /** @type {Record<string, any>} */ (raw);
    const list = root['Level Sets']?.['Level Set'];

    if (list === undefined) return new LevelsetCatalogue([], root);

    return new LevelsetCatalogue(
      (Array.isArray(list) ? list : [list])
        .filter((item) => item !== null && typeof item === 'object')
        .map((item) => Levelset.from(item)),
      root,
    );
  }

  /**
   * How many level sets the cache holds.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.items.length;
  }

  /**
   * Every level set, in file order.
   *
   * @returns {Levelset[]} A copy of the list.
   */
  get all() {
    return [...this.items];
  }

  /**
   * File names of every level set, in file order.
   *
   * @returns {string[]} The names.
   */
  get names() {
    return this.items.map((item) => item.fileName);
  }

  /**
   * Looks one level set up by file name or full path.
   *
   * The game stores short file names in `Levelsets.dat` and full paths in
   * `Stats.dat` (`Rounds/.../1 Main 1 Ricochet Station`), so the lookup
   * accepts both and falls back to a case-insensitive match.
   *
   * @param {string} fileName File name or path.
   * @returns {Levelset | undefined} The level set, when the cache has it.
   */
  get(fileName) {
    if (typeof fileName !== 'string' || fileName.length === 0) return undefined;

    const normalized = fileName.replace(/\\/g, '/');
    const leaf = normalized.split('/').pop() ?? normalized;
    const lower = leaf.toLowerCase();

    return (
      this.items.find((item) => item.fileName === fileName) ??
      this.items.find((item) => item.fileName === leaf) ??
      this.items.find((item) => item.fileName.toLowerCase() === lower)
    );
  }

  /**
   * Whether the cache knows a level set.
   *
   * @param {string} fileName File name, without extension.
   * @returns {boolean} `true` when the cache has it.
   */
  has(fileName) {
    return this.get(fileName) !== undefined;
  }

  /**
   * Iterates over the level sets.
   *
   * @returns {IterableIterator<Levelset>} The level sets.
   */
  [Symbol.iterator]() {
    return this.items[Symbol.iterator]();
  }

  /**
   * The raw nodes, in file order.
   *
   * @returns {Array<Record<string, any>>} The raw nodes.
   */
  toJSON() {
    return this.items.map((item) => item.raw);
  }

  /**
   * The full `CRoundSetInfoCache` document, preserving unknown fields.
   *
   * @returns {Record<string, any>} The root node.
   */
  toDocument() {
    if (
      this.raw !== null &&
      typeof this.raw === 'object' &&
      (this.raw.__class__ === 'CRoundSetInfoCache' || this.raw['Level Sets'] !== undefined)
    ) {
      return this.raw;
    }

    return {
      __class__: 'CRoundSetInfoCache',
      'Level Sets': {
        __class__: 'Array',
        ...(this.items.length > 0
          ? {
              'Item Count': this.items.length,
              'Level Set': this.items.map((item) => item.raw),
            }
          : {}),
      },
    };
  }

  /**
   * @returns {string} A short description, for logs.
   */
  toString() {
    return `Levelsets(${this.size})`;
  }
}
