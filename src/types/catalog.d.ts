/// <reference path="./reflexive.d.ts" />

/**
 * The level catalog served by the Ricochet Universe gateway.
 *
 * The document is two formats glued together (see
 * [`src/builders/utils/catalog.js`](../builders/utils/catalog.js)):
 *
 * ```text
 * CCatalogWebResponse
 * {
 *   Success=1
 *   SessionID=343882
 *   ...
 * }
 * id,name,rounds,author,...
 * 1,Reflexive B Sides,26,Reflexive,...
 * ```
 *
 * The header is described by {@link CatalogHeader} and every CSV row by
 * {@link CatalogEntry}. Both are validated against
 * [`src/builders/catalog/schema.js`](../builders/catalog/schema.js), which is
 * the single source of truth for the field list, the types and the required
 * flags; these interfaces are the compile-time mirror of that module.
 *
 * @see {@link CatalogFieldType} for the value contract of a single field.
 */

/**
 * Contract a catalog value must satisfy.
 *
 * - `string` — anything, including the empty string.
 * - `text` — like `string`, but an empty value is suspicious.
 * - `integer` — `^-?\d+$`.
 * - `number` — a finite decimal number.
 * - `url` — an absolute `http(s)` URL.
 * - `date` — `YYYY-MM-DD`.
 * - `flag` — `0`, `1` or the empty string.
 * - `list` — `;`-separated values (may be empty).
 * - `id-list` — `;`-separated integers (may be empty).
 */
type CatalogFieldType =
  | 'string'
  | 'text'
  | 'integer'
  | 'number'
  | 'url'
  | 'date'
  | 'flag'
  | 'list'
  | 'id-list';

/**
 * One field of the catalog, as described by the schema module.
 *
 * `key` is the name on the wire, so it is the same string used by
 * {@link CatalogHeader} and {@link CatalogEntry}.
 */
interface CatalogFieldSchema {
  /** Name of the field, exactly as it appears on the wire. */
  key: string;
  /** Contract the value must satisfy. */
  type: CatalogFieldType;
  /** When `true`, a document without the field is rejected. */
  required: boolean;
  /** One line, printed by `catalog schema`. */
  description: string;
  /** Closed set of accepted values, when the field is an enumeration. */
  values?: readonly string[];
  /** Inclusive lower bound (`integer`/`number` only). */
  min?: number;
  /** Inclusive upper bound (`integer`/`number` only). */
  max?: number;
}

/**
 * The `Key=Value` block that precedes the CSV body.
 *
 * Every value is a string: the format has no types, and the game keeps them
 * verbatim. The URLs are absolute and end with a `/` (or with the query string
 * the server expects), so a level set name can be appended to `downloadUrl`
 * without any further processing.
 */
interface CatalogHeader {
  /** `1` when the request was understood. */
  Success: string;
  /** Opaque session token, sent back on every write request. */
  SessionID: string;
  /** Where the catalog came from; also the key of the session cache. */
  'Catalog URL': string;
  /** Prefix of a level set download. */
  'Download URL': string;
  /** `multipart/form-data` endpoint that receives a level set. */
  'Submit URL': string;
  /** Base URL every `imageurl` is resolved against. */
  'Image URL': string;
  /** Endpoint that receives the player ratings CSV. */
  'Rate URL': string;
  /** Feature flag, cached verbatim. */
  'Can Test PreRelease Levels': string;
  /** Feature flag, cached verbatim. */
  'Can Apply Star Tags': string;
  /** Shown by the game when it is out of date. */
  'New Build Message': string;
}

/** Name of a header field. */
type CatalogHeaderKey = keyof CatalogHeader;

/**
 * One row of the catalog: a level set.
 *
 * Every column is a string because that is what the CSV carries; use
 * `Number(entry.rounds)` (or the `entry*` helpers in
 * [`utils/catalog.js`](../builders/utils/catalog.js)) to read a number.
 */
interface CatalogEntry {
  /** Stable identifier of the level set. */
  id: string;
  /** Display name; also the file name of the download. */
  name: string;
  /** Number of rounds in the level set. */
  rounds: string;
  /** Author of the level set. */
  author: string;
  /** Publication date (`YYYY-MM-DD`). */
  date: string;
  /** `1` when the level set is featured on the front page. */
  featured: string;
  /** `1` for Ricochet Infinity, `2` for Lost Worlds. */
  gameversion: string;
  /** `1` when the level set is a pre-release build. */
  prerelease: string;
  /** Minimum game build, when the level set needs one. */
  required_build: string;
  /** Thumbnail, relative to the `Image URL` header field. */
  imageurl: string;
  /** Average rating, 0-15. */
  rating: string;
  /** Number of downloads. */
  downloads: string;
  /** Free-form description. */
  description: string;
  /** `;`-separated tags. */
  tags: string;
  /** Average overall rating, 0-15. */
  overall_rating: string;
  /** Number of overall ratings. */
  overall_ratings: string;
  /** Average fun rating, 0-15. */
  fun_rating: string;
  /** Number of fun ratings. */
  fun_ratings: string;
  /** Average graphics rating, 0-15. */
  graphics_rating: string;
  /** Number of graphics ratings. */
  graphics_ratings: string;
  /** `;`-separated ids of related level sets. */
  also_like: string;
}

/** Name of a catalog column. */
type CatalogColumn = keyof CatalogEntry;

/**
 * A single problem found by `validateCatalog()`.
 *
 * `path` locates the offending value (`header.SessionID`,
 * `entries[3].rating`), so it can be printed as-is.
 */
interface CatalogIssue {
  /** `error` fails the validation, `warning` does not. */
  severity: 'error' | 'warning';
  /** Machine-readable identifier of the problem. */
  code: string;
  /** Location of the value, e.g. `entries[3].rating`. */
  path: string;
  /** Human readable explanation. */
  message: string;
}

/** Result of {@link validateCatalog}. */
interface CatalogValidationResult {
  /** `true` when no issue has `severity: 'error'`. */
  ok: boolean;
  /** Every problem found, in document order. */
  issues: CatalogIssue[];
  /** Number of values that were validated. */
  checked: number;
  /** Columns the document actually declared. */
  columns: string[];
  /** Header fields the document actually declared. */
  headerFields: string[];
}
