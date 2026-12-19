/**
 * The level server.
 *
 * The catalog is a `Key=Value` header followed by a CSV of level sets. The
 * builder parses it in `src/builders/utils/catalog.js`; this is the model a
 * game needs: which sets exist, what they cost, and what the player already
 * downloaded.
 *
 * ```js
 * const catalog = Catalog.from(parsed);
 * catalog.search('space').map((entry) => entry.name);
 * ```
 *
 * @module game/Catalog
 */

/**
 * One level set the server knows about.
 *
 * @typedef {object} CatalogEntry
 * @property {string} name Name the author gave the set.
 * @property {string} author Author name.
 * @property {string} description One-line blurb.
 * @property {string} url Download URL.
 * @property {string} image Preview image URL.
 * @property {number} rounds Number of rounds.
 * @property {number} rating Average rating, `0`-`5`.
 * @property {number} downloads Times the set was downloaded.
 * @property {string} id Server-side identifier.
 */

/**
 * A catalog, as the game reads it.
 */
export class Catalog {
  /**
   * @param {CatalogEntry[]} [entries] Level sets the server listed.
   * @param {Record<string, string>} [header] Header the server sent.
   */
  constructor(entries = [], header = {}) {
    /** Level sets the server listed. */
    this.entries = entries;
    /** Header the server sent. */
    this.header = header;
  }

  /**
   * Reads a parsed catalog.
   *
   * @param {unknown} raw Value `parseCatalog` returns.
   * @returns {Catalog} The catalog.
   */
  static from(raw) {
    const value = /** @type {any} */ (raw);
    if (value === null || typeof value !== 'object') return new Catalog();

    const entries = Array.isArray(value.entries) ? value.entries : [];

    return new Catalog(
      entries.map((/** @type {any} */ entry) => ({
        name: String(entry.name ?? entry.Name ?? ''),
        author: String(entry.author ?? entry.Author ?? ''),
        description: String(entry.description ?? entry.Description ?? ''),
        url: String(entry.url ?? entry['Download URL'] ?? ''),
        image: String(entry.image ?? entry['Image URL'] ?? ''),
        rounds: Number(entry.rounds ?? entry.Rounds ?? 0),
        rating: Number(entry.rating ?? entry.Rating ?? 0),
        downloads: Number(entry.downloads ?? entry.Downloads ?? 0),
        id: String(entry.id ?? entry.ID ?? ''),
      })),
      value.header ?? {},
    );
  }

  /**
   * How many level sets the server listed.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.entries.length;
  }

  /**
   * Searches the name, the author and the description.
   *
   * @param {string} query Text to look for, case insensitive.
   * @returns {CatalogEntry[]} The entries that match, in server order.
   */
  search(query) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return [...this.entries];

    return this.entries.filter((entry) =>
      `${entry.name}\n${entry.author}\n${entry.description}`.toLowerCase().includes(needle),
    );
  }

  /**
   * Sorts the catalog.
   *
   * @param {'name' | 'author' | 'rounds' | 'rating' | 'downloads'} by Field to sort by.
   * @param {'asc' | 'desc'} [order] Direction.
   * @returns {CatalogEntry[]} A sorted copy.
   */
  sort(by, order = 'asc') {
    const direction = order === 'asc' ? 1 : -1;

    return [...this.entries].sort((a, b) => {
      const left = a[by];
      const right = b[by];

      if (typeof left === 'number' && typeof right === 'number') {
        return (left - right) * direction;
      }

      return String(left).localeCompare(String(right)) * direction;
    });
  }

  /**
   * The rating the server gave a set, clamped to the `0`-`5` the game shows.
   *
   * @param {CatalogEntry} entry Entry to read.
   * @returns {number} The rating.
   */
  static stars(entry) {
    return Math.min(5, Math.max(0, entry.rating));
  }
}

/**
 * A rating the player sent back.
 *
 * `CRatingData` is what `syncratings.php` receives, one per level set.
 */
export class Rating {
  /**
   * @param {string} id Level set the rating is for.
   * @param {number} stars Stars the player gave, `0`-`5`.
   */
  constructor(id, stars) {
    /** Level set the rating is for. */
    this.id = id;
    /** Stars the player gave, `0`-`5`. */
    this.stars = Math.min(5, Math.max(0, Math.round(stars)));
  }

  /**
   * Serialises the rating the way the gateway expects it.
   *
   * @returns {string} A single CSV row.
   */
  toCSV() {
    return `${this.id},${this.stars}`;
  }
}
