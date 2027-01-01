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

/** Extension of a level set that predates Lost Worlds. */
const EXTENSION = '.RicochetI';

/** Extension of a Lost Worlds level set. */
const LOST_WORLDS_EXTENSION = '.RicochetLW';

/**
 * One level set the server knows about.
 *
 * @typedef {object} CatalogEntry
 * @property {string} id Server-side identifier.
 * @property {string} name Name the author gave the set.
 * @property {string} author Author name.
 * @property {string} description One-line blurb.
 * @property {string} url Download URL.
 * @property {string} image Preview image URL.
 * @property {string} file File name of the download, extension included.
 * @property {number} rounds Number of rounds.
 * @property {number} rating Average rating, `0`-`15`.
 * @property {number} overallRating Average overall rating, `0`-`15`.
 * @property {number} gameplayRating Average gameplay rating, `0`-`15`.
 * @property {number} visualsRating Average visuals rating, `0`-`15`.
 * @property {number} ratings Number of overall ratings.
 * @property {number} downloads Times the set was downloaded.
 * @property {string} date Publication date, `YYYY-MM-DD`.
 * @property {string[]} tags Tags the author gave the set.
 * @property {string} gameVersion `2` for Lost Worlds, `3` for Ricochet Infinity.
 * @property {boolean} featured Whether the server features the set.
 * @property {boolean} prerelease Whether the set is a pre-release build.
 * @property {string} requiredBuild Minimum game build, empty when there is none.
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
   * Both the document the builder parses (a `header` as a list of `Key=Value`
   * pairs, every value a string) and an object that is already normalised are
   * accepted, so a catalog can be rebuilt from a cached copy of either.
   *
   * @param {unknown} raw Value `parseCatalog` returns.
   * @returns {Catalog} The catalog.
   */
  static from(raw) {
    if (raw === null || typeof raw !== 'object') return new Catalog();

    const value = /** @type {ReflexiveObject} */ (raw);
    const header = Catalog.header(value.header);
    const entries = Array.isArray(value.entries) ? value.entries : [];

    return new Catalog(
      entries.map((entry) => Catalog.entry(/** @type {ReflexiveObject} */ (entry), header)),
      header,
    );
  }

  /**
   * Normalises the `Key=Value` block, which is a list of pairs on the wire.
   *
   * @param {unknown} raw Header as the document, or as a parsed object.
   * @returns {Record<string, string>} The header, keyed by field name.
   */
  static header(raw) {
    if (raw === null || typeof raw !== 'object') return {};
    if (!Array.isArray(raw)) return { ...raw };

    return Object.fromEntries(
      raw
        .filter((field) => field !== null && typeof field === 'object' && 'key' in field)
        .map((field) => [String(field.key), String(field.value ?? '')]),
    );
  }

  /**
   * Normalises one CSV row into the entry the game reads.
   *
   * @param {ReflexiveObject} raw Row as `parseCatalog` returns it.
   * @param {Record<string, string>} header Header of the catalog that owns it.
   * @returns {CatalogEntry} The entry.
   */
  static entry(raw, header = {}) {
    const name = String(raw.name ?? raw.Name ?? '');
    const gameVersion = String(raw.gameversion ?? raw.gameVersion ?? raw.GameVersion ?? '');
    const extension = gameVersion === '2' ? LOST_WORLDS_EXTENSION : EXTENSION;
    /** @param {unknown} value @returns {boolean} */
    const flag = (value) => value === true || String(value ?? '') === '1';

    return {
      id: String(raw.id ?? raw.ID ?? ''),
      name,
      author: String(raw.author ?? raw.Author ?? ''),
      description: String(raw.description ?? raw.Description ?? ''),
      url: String(raw.url ?? append(header['Download URL'], name + extension)),
      image: String(raw.image ?? resolve(header['Image URL'], raw.imageurl)),
      file: String(raw.file ?? name + extension),
      rounds: Number(raw.rounds ?? raw.Rounds ?? 0),
      rating: Number(raw.rating ?? raw.Rating ?? 0),
      overallRating: Number(raw.overall_rating ?? raw.overallRating ?? 0),
      gameplayRating: Number(raw.fun_rating ?? raw.gameplayRating ?? 0),
      visualsRating: Number(raw.graphics_rating ?? raw.visualsRating ?? 0),
      ratings: Number(raw.overall_ratings ?? raw.ratings ?? 0),
      downloads: Number(raw.downloads ?? raw.Downloads ?? 0),
      date: String(raw.date ?? raw.Date ?? ''),
      tags: tags(raw.tags ?? raw.Tags),
      gameVersion,
      featured: flag(raw.featured),
      prerelease: flag(raw.prerelease),
      requiredBuild: String(raw.required_build ?? raw.requiredBuild ?? ''),
    };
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
   * Finds a level set by id, or by (case-insensitive) name.
   *
   * @param {string} query Identifier or name.
   * @returns {CatalogEntry | undefined} The entry, if the catalog has it.
   */
  find(query) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) return undefined;

    return (
      this.entries.find((entry) => entry.id === query.trim()) ??
      this.entries.find((entry) => entry.name.toLowerCase() === needle)
    );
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
 * Appends a file name to a prefix, which is how `Download URL` works: it
 * already ends with the folder, so the name is concatenated and not resolved.
 *
 * @param {string | undefined} base Prefix the server advertised.
 * @param {string} file File name to append.
 * @returns {string} The absolute URL, or the empty string.
 */
function append(base, file) {
  if (base === undefined || base.length === 0) return '';

  return `${base}${encodeURIComponent(file)}`;
}

/**
 * Resolves a path against a base URL.
 *
 * @param {string | undefined} base Base the server advertised.
 * @param {unknown} path Path to resolve against it.
 * @returns {string} The absolute URL, or the empty string.
 */
function resolve(base, path) {
  if (base === undefined || base.length === 0) return '';
  if (typeof path !== 'string' || path.length === 0) return '';

  try {
    return new URL(path, base).toString();
  } catch {
    return '';
  }
}

/**
 * Reads the `;`-separated list of tags the server sends.
 *
 * @param {unknown} raw Tags, as the document sends them or already parsed.
 * @returns {string[]} The tags, empty when there are none.
 */
function tags(raw) {
  if (Array.isArray(raw)) return raw.map((tag) => String(tag));
  if (typeof raw !== 'string' || raw.length === 0) return [];

  return raw.split(';').filter((tag) => tag.length > 0);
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
