import { Catalog, Rating } from '#data/Catalog.js';
import { decodeCatalogText, parseCatalog } from '#builders/utils/catalog.js';
import {
  createDateFilter,
  intersectDateFilters,
  matchesDateFilter,
  parseDateFilter,
} from '#builders/catalog/dates.js';
import {
  DEFAULT_TIMEOUT,
  downloadLevelSet,
  fetchCatalog,
  submitLevelSet,
  syncRatings,
} from '#builders/catalog/client.js';

/**
 * Criteria accepted by {@link CatalogService.filter}.
 *
 * `query` is matched against the name, the author, the description and the
 * tags. The date fields are the same ones the `catalog list` command accepts,
 * and they compose: `{ year: 2020, month: 5 }` is "May 2020".
 *
 * @typedef {object} CatalogFilter
 * @property {string} [query] Text to look for, case insensitive.
 * @property {string} [date] Date expression (`2020`, `2020-05`, `2020..2021`, …).
 * @property {string} [from] First publication day, inclusive.
 * @property {string} [to] Last publication day, inclusive.
 * @property {string} [after] First publication day, exclusive.
 * @property {string} [before] Last publication day, exclusive.
 * @property {string} [on] A specific day, month or year.
 * @property {number | string} [year] Publication year.
 * @property {number | string} [month] Publication month (`1`-`12`).
 * @property {number | string} [day] Day of the month.
 */

/**
 * Builds the date filter described by a {@link CatalogFilter}.
 *
 * @param {CatalogFilter} criteria Criteria to read.
 * @returns {import('#builders/catalog/dates.js').DateFilter} The filter.
 */
function toDateFilter(criteria) {
  /** @type {import('#builders/catalog/dates.js').DateFilter[]} */
  const filters = [];

  /**
   * Adds an expression, ignoring the empty ones.
   *
   * @param {string | undefined} expression Expression to parse.
   * @returns {void}
   */
  const add = (expression) => {
    if (expression === undefined) return;

    const text = String(expression).trim();
    if (text.length > 0) filters.push(parseDateFilter(text));
  };

  add(criteria.date);
  add(criteria.from === undefined ? undefined : `>=${criteria.from}`);
  add(criteria.to === undefined ? undefined : `<=${criteria.to}`);
  add(criteria.after === undefined ? undefined : `>${criteria.after}`);
  add(criteria.before === undefined ? undefined : `<${criteria.before}`);
  add(criteria.on);

  if (criteria.year !== undefined || criteria.month !== undefined || criteria.day !== undefined) {
    filters.push(
      createDateFilter({
        year: criteria.year,
        month: criteria.month,
        day: criteria.day,
      }),
    );
  }

  return filters.reduce(intersectDateFilters, createDateFilter());
}

/**
 * Answers whether an entry matches the free-text part of a filter.
 *
 * @param {import('#data/Catalog.js').CatalogEntry} entry Entry to test.
 * @param {string} needle Lower-case text to look for.
 * @returns {boolean} `true` when the entry matches.
 */
function matchesText(entry, needle) {
  if (needle.length === 0) return true;

  return `${entry.name}\n${entry.author}\n${entry.description}\n${entry.tags.join('\n')}`
    .toLowerCase()
    .includes(needle);
}

/**
 * Catalog `open()` falls back to when the caller does not name one.
 *
 * The CLI keeps the URL in `ricochet.config.json`, which a tab cannot read, so
 * the host that can (Vite at build time, or Node) hands it over with
 * {@link setDefaultCatalogUrl} before the first `open()`.
 *
 * @type {string | undefined}
 */
let defaultUrl;

/**
 * Sets the catalog {@link CatalogService.open} opens when it is not given one.
 *
 * @param {string | null | undefined} url `catalog_url`, or a falsy value to forget it.
 * @returns {void}
 */
export function setDefaultCatalogUrl(url) {
  const value = typeof url === 'string' ? url.trim() : '';

  defaultUrl = value.length === 0 ? undefined : value;
}

/**
 * The catalog {@link CatalogService.open} opens when it is not given one.
 *
 * @returns {string | undefined} The configured URL, if the host set one.
 */
export function getDefaultCatalogUrl() {
  return defaultUrl;
}

/**
 * The level server, in memory.
 *
 * [`Catalog`](../data/Catalog.js) models the document; this is the four
 * endpoints the document advertises, with the document already parsed:
 *
 * ```js
 * import { CatalogService } from '#api/index.js';
 *
 * const service = await CatalogService.open('https://<URL>/gateway/catalog.php');
 *
 * service.search('space').map((entry) => entry.name);
 *
 * const { data } = await service.download(service.find('Reflexive B Sides'));
 * ```
 *
 * Nothing is downloaded until it is asked for: {@link CatalogService.open}
 * fetches the catalog (the only request the browser needs to list the level
 * sets), and the three write endpoints are one method each. The transport is
 * the universal one in `src/builders/catalog/`, so the same code runs in the
 * CLI (Node) and in a browser tab.
 */
export class CatalogService {
  /**
   * @param {Catalog} catalog The document, parsed.
   * @param {{ url?: string; timeout?: number; userAgent?: string }} [options] Session options.
   */
  constructor(catalog, options = {}) {
    /** The catalog itself, as the game reads it. */
    this.catalog = catalog;
    /** URL the catalog was downloaded from, when it came from a server. */
    this.url = options.url;
    /** Timeout of every request this service makes, in milliseconds. */
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    /** Override of the game user agent, which is what the gateway expects. */
    this.userAgent = options.userAgent;
  }

  /**
   * Downloads the catalog.
   *
   * @param {string} [url] `Catalog URL`; the configured one when omitted.
   * @param {{ timeout?: number; userAgent?: string }} [options] Request options.
   * @returns {Promise<CatalogService>} The service, ready to answer.
   * @throws {Error} When there is no URL to open, the server cannot be reached
   *   or it answers with a non-2xx status.
   */
  static async open(url = getDefaultCatalogUrl(), options = {}) {
    if (typeof url !== 'string' || url.length === 0) {
      throw new Error(
        'CatalogService.open: no catalog URL. Pass one, or set "catalog_url" in ricochet.config.json.',
      );
    }

    const document = await fetchCatalog(url, options);
    const service = CatalogService.parse(decodeCatalogText(document), { ...options, url });

    return service;
  }

  /**
   * Reads a catalog that is already on disk, without touching the network.
   *
   * @param {string} document The document, decoded with `decodeCatalogText`.
   * @param {{ url?: string; timeout?: number; userAgent?: string }} [options] Session options.
   * @returns {CatalogService} The service, ready to answer.
   */
  static parse(document, options = {}) {
    return new CatalogService(Catalog.from(parseCatalog(document)), options);
  }

  /**
   * Wraps a catalog that is already parsed.
   *
   * @param {Catalog} catalog Catalog to serve.
   * @param {{ url?: string; timeout?: number; userAgent?: string }} [options] Session options.
   * @returns {CatalogService} The service, ready to answer.
   */
  static wrap(catalog, options = {}) {
    return new CatalogService(catalog, options);
  }

  /**
   * The header the server sent, keyed by field name.
   *
   * @returns {Record<string, string>} The header.
   */
  get header() {
    return this.catalog.header;
  }

  /**
   * The session token every write request has to send back.
   *
   * @returns {string} The token, empty when the server did not send one.
   */
  get sessionId() {
    return this.header.SessionID ?? '';
  }

  /**
   * The level sets the server listed.
   *
   * @returns {import('#data/Catalog.js').CatalogEntry[]} The entries, in server order.
   */
  get entries() {
    return this.catalog.entries;
  }

  /**
   * How many level sets the server listed.
   *
   * @returns {number} The count.
   */
  get size() {
    return this.catalog.size;
  }

  /**
   * Searches the name, the author and the description.
   *
   * @param {string} query Text to look for, case insensitive.
   * @returns {import('#data/Catalog.js').CatalogEntry[]} The entries that match.
   */
  search(query) {
    return this.catalog.search(query);
  }

  /**
   * Filters the catalog by text and/or publication date.
   *
   * The criteria are the same the `catalog list` command accepts, so a level
   * browser and the CLI answer the same question the same way:
   *
   * ```js
   * service.filter({ query: 'classic', year: 2020 });
   * service.filter({ from: '2020-01-01', to: '2020-06-30' });
   * service.filter({ date: '2020-05, 2022' });
   * service.filter({ after: '2020', before: '2023' });
   * ```
   *
   * @param {CatalogFilter} [criteria] What to keep.
   * @returns {import('#data/Catalog.js').CatalogEntry[]} The entries that match.
   * @throws {Error} When a date expression is not valid.
   */
  filter(criteria = {}) {
    const needle = (criteria.query ?? '').trim().toLowerCase();
    const dateFilter = toDateFilter(criteria);

    return this.catalog.entries.filter(
      (entry) => matchesDateFilter(entry.date, dateFilter) && matchesText(entry, needle),
    );
  }

  /**
   * Filters the catalog by publication date.
   *
   * Shorthand for `filter({ date })`; see
   * [`dates.js`](../builders/catalog/dates.js) for the expression language.
   *
   * @param {string} expression Date expression (`2020`, `2020-05`, `2020..2021`, …).
   * @returns {import('#data/Catalog.js').CatalogEntry[]} The entries that match.
   * @throws {Error} When the expression is not valid.
   */
  byDate(expression) {
    return this.filter({ date: expression });
  }

  /**
   * Sorts the catalog.
   *
   * @param {'name' | 'author' | 'rounds' | 'rating' | 'downloads'} by Field to sort by.
   * @param {'asc' | 'desc'} [order] Direction.
   * @returns {import('#data/Catalog.js').CatalogEntry[]} A sorted copy.
   */
  sort(by, order = 'asc') {
    return this.catalog.sort(by, order);
  }

  /**
   * Finds a level set by id, or by (case-insensitive) name.
   *
   * @param {string} query Identifier or name.
   * @returns {import('#data/Catalog.js').CatalogEntry | undefined} The entry, if the server has it.
   */
  find(query) {
    return this.catalog.find(query);
  }

  /**
   * Downloads a level set.
   *
   * @param {string | import('#data/Catalog.js').CatalogEntry} target Entry to download, or its id/name.
   * @param {{ timeout?: number }} [options] Request options.
   * @returns {Promise<{ url: string; file: string; data: Uint8Array }>} Where it came from and its bytes.
   * @throws {Error} When the catalog does not list the level set.
   */
  async download(target, options = {}) {
    const entry = this.#entry(target);

    const { url, data } = await downloadLevelSet(
      this.#endpoint('Download URL'),
      entry.file,
      this.#request(options),
    );

    return { url, file: entry.file, data };
  }

  /**
   * Uploads a level set.
   *
   * @param {string} fileName Name to upload it under, `.RicochetI` included.
   * @param {Uint8Array} data Contents of the level set.
   * @param {{ timeout?: number }} [options] Request options.
   * @returns {Promise<{ success: boolean; error: string; raw: string }>} The parsed response.
   */
  async submit(fileName, data, options = {}) {
    const submitUrl = this.#endpoint('Submit URL');

    return submitLevelSet(
      submitUrl,
      { fileName, data, sessionId: this.sessionId },
      this.#request(options),
    );
  }

  /**
   * Uploads the player's ratings.
   *
   * The gateway asks for an overall, a fun and a graphics rating; the game only
   * ever shows the player one row of stars, so that is the number sent for all
   * three (the `0`-`5` the game draws becomes the `0`-`15` the server stores).
   *
   * @param {string} playerName Name of the player, 1-13 characters.
   * @param {Array<Rating | { id: string; stars: number }>} ratings Ratings to send.
   * @param {{ timeout?: number }} [options] Request options.
   * @returns {Promise<{ status: number; body: string }>} The parsed response.
   * @throws {Error} When the catalog does not list one of the level sets.
   */
  async rate(playerName, ratings, options = {}) {
    const rateUrl = this.#endpoint('Rate URL');

    const rows = ratings.map((rating) => {
      const value = rating instanceof Rating ? rating : new Rating(rating.id, rating.stars);
      const entry = this.#entry(value.id);

      return {
        playerName,
        levelSetName: entry.name,
        overall: value.stars * 3,
        fun: value.stars * 3,
        graphics: value.stars * 3,
      };
    });

    return syncRatings(rateUrl, rows, { ...this.#request(options), sessionId: this.sessionId });
  }

  /**
   * What the catalog is, without the network.
   *
   * @returns {{ url: string | undefined; size: number; sessionId: string }} The summary.
   */
  toJSON() {
    return { url: this.url, size: this.size, sessionId: this.sessionId };
  }

  /**
   * Resolves an entry, or explains why it cannot.
   *
   * @param {string | import('#data/Catalog.js').CatalogEntry} target Entry, or its id/name.
   * @returns {import('#data/Catalog.js').CatalogEntry} The entry.
   * @throws {Error} When the catalog does not list it.
   */
  #entry(target) {
    if (typeof target !== 'string') return target;

    const entry = this.catalog.find(target);

    if (entry === undefined) {
      throw new Error(`CatalogService: no level set matches ${JSON.stringify(target)}.`);
    }

    return entry;
  }

  /**
   * Reads an endpoint the catalog advertises.
   *
   * @param {string} name Header field that holds it.
   * @returns {string} The URL.
   * @throws {Error} When the server did not advertise it.
   */
  #endpoint(name) {
    const url = this.header[name];

    if (url === undefined || url.length === 0) {
      throw new Error(`CatalogService: the catalog does not advertise a "${name}".`);
    }

    return url;
  }

  /**
   * The options every request of this service is made with.
   *
   * @param {{ timeout?: number }} options Per-call options.
   * @returns {{ timeout: number; userAgent: string | undefined }} The request options.
   */
  #request(options) {
    return { timeout: options.timeout ?? this.timeout, userAgent: this.userAgent };
  }
}
