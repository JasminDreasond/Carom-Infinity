/**
 * Codec for the level catalog served by the Ricochet Universe gateway.
 *
 * The game downloads a single `text/plain` document from `Catalog URL` that is
 * two documents glued together:
 *
 * ```text
 * CCatalogWebResponse
 * {
 *   Success=1
 *   SessionID=343882
 *   Catalog URL=https://<URL>/gateway/catalog.php
 *   ...
 * }
 * id,name,rounds,author,date,...
 * 1,Reflexive B Sides,26,Reflexive,2004-04-22,...
 * ```
 *
 * The header is the Reflexive `Key=Value` object format (the same one
 * [`reflexive.js`](reflexive.js) parses) and the body is a CSV whose columns
 * are declared by its own first row. The server escapes `,` as `;` inside every
 * field, so a plain `split(',')` is lossless.
 *
 * The document is served as Windows-1252 with CRLF line endings. Both are
 * preserved so {@link serializeCatalog} reproduces the original bytes.
 *
 * @module builders/utils/catalog
 */

/** Class name the game expects on the first line. */
export const CATALOG_CLASS = 'CCatalogWebResponse';

/** Line ending the game (and the gateway) uses. */
export const CATALOG_EOL = '\r\n';

/**
 * Header keys the CLI understands, in the order the gateway writes them.
 *
 * @type {readonly string[]}
 */
export const CATALOG_KEYS = Object.freeze([
  'Success',
  'SessionID',
  'Catalog URL',
  'Download URL',
  'Submit URL',
  'Image URL',
  'Rate URL',
  'Can Test PreRelease Levels',
  'Can Apply Star Tags',
  'New Build Message',
]);

/**
 * @typedef {object} CatalogHeaderField
 * @property {string} key
 * @property {string} value
 */

/**
 * One CSV row. Every column is a string; `_extra` holds the fields of a row
 * that is wider than the header, so a round-trip never drops data.
 *
 * @typedef {Record<string, string> & { _extra?: string[] }} CatalogEntry
 */

/**
 * @typedef {object} Catalog
 * @property {string} class Name of the response object (`CCatalogWebResponse`).
 * @property {string} eol Line ending used by the source document.
 * @property {CatalogHeaderField[]} header Ordered `Key=Value` pairs, duplicates included.
 * @property {string[]} columns Column names, in the order they appear in the CSV.
 * @property {CatalogEntry[]} entries One object per level set, keyed by `columns`.
 */

/**
 * `TextDecoder` for the legacy code page the gateway serves.
 *
 * @type {TextDecoder}
 */
const CP1252_DECODER = new TextDecoder('windows-1252');

/**
 * Reverse of {@link CP1252_DECODER}, built from the decoder itself so the two
 * can never drift. The five bytes Windows-1252 leaves undefined round-trip
 * through the C1 control range, which keeps the mapping a bijection.
 *
 * @type {Map<string, number>}
 */
const CP1252_ENCODER = (() => {
  /** @type {Map<string, number>} */
  const map = new Map();

  for (let byte = 0; byte < 256; byte += 1) {
    const char = CP1252_DECODER.decode(Uint8Array.of(byte));
    if (!map.has(char)) map.set(char, byte);
  }

  return map;
})();

/**
 * Decodes a catalog document into a string without losing a single byte.
 *
 * @param {Uint8Array} buffer Raw bytes as served by the gateway.
 * @returns {string}
 */
export function decodeCatalogText(buffer) {
  return CP1252_DECODER.decode(buffer);
}

/**
 * Encodes a catalog document back into Windows-1252.
 *
 * @param {string} text
 * @returns {Buffer}
 * @throws {Error} When `text` holds a character Windows-1252 cannot represent.
 */
export function encodeCatalogText(text) {
  const bytes = new Uint8Array(text.length);

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const byte = CP1252_ENCODER.get(char);

    if (byte === undefined) {
      const code = /** @type {number} */ (char.codePointAt(0));
      throw new Error(
        `encodeCatalogText: ${JSON.stringify(char)} (U+${code.toString(16).toUpperCase().padStart(4, '0')}) ` +
          'cannot be encoded as Windows-1252.',
      );
    }

    bytes[index] = byte;
  }

  return Buffer.from(bytes);
}

/**
 * @param {string} line
 * @returns {boolean} `true` when the line carries no information.
 */
function isBlank(line) {
  return line.trim().length === 0;
}

/**
 * Splits a catalog document into its two halves.
 *
 * @param {string} text
 * @returns {{ headerLines: string[]; bodyLines: string[]; eol: string; trailingEol: boolean }}
 * @throws {TypeError} When `text` is not a string.
 * @throws {Error} When the document has no `{ ... }` header block.
 */
function splitDocument(text) {
  if (typeof text !== 'string') {
    throw new TypeError('parseCatalog: "text" must be a string.');
  }

  const normalized = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const eol = normalized.includes('\r\n') ? '\r\n' : '\n';
  const trailingEol = normalized.endsWith('\n');
  const lines = normalized.split(/\r?\n/);

  if (trailingEol) lines.pop();

  const open = lines.findIndex((line) => line.trim() === '{');
  if (open === -1) {
    throw new Error('parseCatalog: missing the "{" that opens the response header.');
  }

  const close = lines.findIndex((line, index) => index > open && line.trim() === '}');
  if (close === -1) {
    throw new Error('parseCatalog: missing the "}" that closes the response header.');
  }

  return {
    headerLines: lines.slice(0, open).concat(lines.slice(open + 1, close)),
    bodyLines: lines.slice(close + 1),
    eol,
    trailingEol,
  };
}

/**
 * Parses the `Key=Value` block that precedes the CSV body.
 *
 * @param {string[]} lines
 * @returns {CatalogHeaderField[]}
 */
function parseHeader(lines) {
  /** @type {CatalogHeaderField[]} */
  const header = [];

  for (const line of lines) {
    if (isBlank(line)) continue;

    const separator = line.indexOf('=');
    if (separator === -1) {
      throw new Error(`parseCatalog: malformed header line ${JSON.stringify(line)}.`);
    }

    header.push({ key: line.slice(0, separator).trim(), value: line.slice(separator + 1) });
  }

  return header;
}

/**
 * Parses a catalog document.
 *
 * @param {string} text Document decoded with {@link decodeCatalogText}.
 * @returns {Catalog}
 * @throws {Error} When the document is not a catalog.
 */
export function parseCatalog(text) {
  const { headerLines, bodyLines, eol } = splitDocument(text);
  const [className = '', ...fields] = headerLines;

  if (className.trim().length === 0) {
    throw new Error('parseCatalog: the response header is empty.');
  }

  const header = parseHeader(fields);

  const rows = bodyLines.filter((line) => !isBlank(line));
  const [columnLine = '', ...dataLines] = rows;
  const columns = columnLine.length === 0 ? [] : columnLine.split(',');

  /** @type {CatalogEntry[]} */
  const entries = dataLines.map((line) => {
    const fields = line.split(',');
    /** @type {CatalogEntry} */
    const entry = {};

    for (let index = 0; index < columns.length; index += 1) {
      entry[columns[index]] = fields[index] ?? '';
    }

    // A row wider than the header is not something the gateway emits, but the
    // extra fields are kept so a round-trip never drops data.
    if (fields.length > columns.length) {
      entry._extra = fields.slice(columns.length);
    }

    return entry;
  });

  return { class: className.trim(), eol, header, columns, entries };
}

/**
 * Serializes a catalog back into the format the game downloads.
 *
 * @param {Catalog} catalog
 * @returns {string}
 * @throws {TypeError} When `catalog` is not an object.
 */
export function serializeCatalog(catalog) {
  if (catalog === null || typeof catalog !== 'object') {
    throw new TypeError('serializeCatalog: "catalog" must be an object.');
  }

  const eol = catalog.eol === '\n' ? '\n' : CATALOG_EOL;
  const lines = [catalog.class || CATALOG_CLASS, '{'];

  for (const { key, value } of catalog.header) {
    lines.push(`  ${key}=${value}`);
  }

  lines.push('}', catalog.columns.join(','));

  for (const entry of catalog.entries) {
    const fields = catalog.columns.map((column) => entry[column] ?? '');
    const extra = entry._extra;

    if (Array.isArray(extra)) fields.push(...extra);

    lines.push(fields.join(','));
  }

  return `${lines.join(eol)}${eol}`;
}

/**
 * Reads a header value, or `undefined` when the key is absent.
 *
 * @param {Catalog} catalog
 * @param {string} key
 * @returns {string | undefined}
 */
export function getHeader(catalog, key) {
  return catalog.header.find((field) => field.key === key)?.value;
}

/**
 * Sets a header value, appending it when the key is new.
 *
 * @param {Catalog} catalog
 * @param {string} key
 * @param {string} value
 * @returns {void}
 */
export function setHeader(catalog, key, value) {
  const field = catalog.header.find((candidate) => candidate.key === key);

  if (field === undefined) {
    catalog.header.push({ key, value });
    return;
  }

  field.value = value;
}

/**
 * File extension the game uses for a level set, based on its `gameversion`.
 *
 * @param {CatalogEntry} entry
 * @returns {'.RicochetI' | '.RicochetLW'}
 */
export function entryExtension(entry) {
  return entry.gameversion === '2' ? '.RicochetLW' : '.RicochetI';
}

/**
 * File name of a level set, e.g. `Reflexive B Sides.RicochetI`.
 *
 * @param {CatalogEntry} entry
 * @returns {string}
 */
export function entryFileName(entry) {
  return `${entry.name ?? ''}${entryExtension(entry)}`;
}

/**
 * Absolute URL of a level set thumbnail, resolved against `Image URL`.
 *
 * @param {Catalog} catalog
 * @param {CatalogEntry} entry
 * @returns {string | null} `null` when the entry has no image or the header is missing.
 */
export function entryImageUrl(catalog, entry) {
  const base = getHeader(catalog, 'Image URL');
  const image = entry.imageurl;

  if (!base || typeof image !== 'string' || image.length === 0) return null;

  try {
    return new URL(image, base).toString();
  } catch {
    return null;
  }
}

/**
 * Finds a level set by `id` or by (case-insensitive) `name`.
 *
 * @param {Catalog} catalog
 * @param {string} query
 * @returns {CatalogEntry | undefined}
 */
export function findEntry(catalog, query) {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return undefined;

  return (
    catalog.entries.find((entry) => entry.id === query.trim()) ??
    catalog.entries.find((entry) => (entry.name ?? '').toLowerCase() === needle)
  );
}
