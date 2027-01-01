/**
 * HTTP client for the Ricochet Universe level gateway.
 *
 * The game talks to four endpoints, all of them advertised by the catalog
 * header (see [`utils/catalog.js`](../utils/catalog.js)):
 *
 * | Header         | Method | Purpose                                         |
 * | :------------- | :----- | :---------------------------------------------- |
 * | `Catalog URL`  | POST   | The level catalog (the document this CLI reads). |
 * | `Download URL` | GET    | `?File=downloads/raw/<name><ext>` → redirect.   |
 * | `Submit URL`   | POST   | `multipart/form-data` upload of a level set.    |
 * | `Rate URL`     | POST   | `action=update` + a CSV of player ratings.      |
 *
 * Every request carries the same `User-Agent` the retail game sends, because
 * the gateway rejects anything else (`AllowOnlyGameUserAgent`).
 *
 * Nothing here knows which runtime it is on: the transport is a separate
 * module ([`transport.js`](transport.js), [`transport.node.js`](transport.node.js),
 * [`transport.browser.js`](transport.browser.js)) and `package.json` picks the
 * one the platform can run, so this file is the same in the CLI, in the
 * browser and in a test.
 *
 * @module builders/catalog/client
 */

import { send } from '#builders/catalog/transport';
import { DEFAULT_TIMEOUT, concatBytes, decodeBytes, toBytes } from '#builders/catalog/transport.js';

export { DEFAULT_TIMEOUT };

/**
 * Options accepted by every request helper.
 *
 * @typedef {object} ClientOptions
 * @property {string} [sessionId] Value of the `SessionID` header field.
 * @property {string} [userAgent] Override the game user agent (tests).
 * @property {number} [timeout] Per-request timeout in milliseconds.
 */

/**
 * Downloads the raw catalog document.
 *
 * The game sends a `POST` with no body; the `GET` variant exists for debugging
 * and is what the CLI uses, because it is cacheable and idempotent.
 *
 * @param {string} url `Catalog URL`.
 * @param {ClientOptions} [options] Request options.
 * @returns {Promise<Uint8Array>} The raw Windows-1252 document.
 */
export async function fetchCatalog(url, options = {}) {
  const response = await send(url, {
    headers: options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent },
    timeout: options.timeout,
  });

  return response.body;
}

/**
 * Downloads a catalog asset, such as a level set thumbnail.
 *
 * The image host sends `Cross-Origin-Resource-Policy: same-origin`, so the
 * browser cannot load it with a plain `<img src>`. Going through the transport
 * keeps the request on the same path as the catalog: the Vite proxy in a tab
 * and the Tauri HTTP plugin on the desktop.
 *
 * @param {string} url Absolute URL of the asset.
 * @param {ClientOptions} [options] Request options.
 * @returns {Promise<Uint8Array>} The raw bytes.
 */
export async function fetchCatalogImage(url, options = {}) {
  const response = await send(url, {
    headers: {
      Accept: 'image/*',
      ...(options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent }),
    },
    timeout: options.timeout,
  });

  return response.body;
}

/**
 * Resolves the final download URL of a level set.
 *
 * `Download URL` already ends with `?File=downloads/raw/`, so the file name is
 * appended verbatim, exactly like the game does.
 *
 * @param {string} downloadUrl Value of the `Download URL` header field.
 * @param {string} fileName e.g. `Reflexive B Sides.RicochetI`.
 * @returns {string} The absolute download URL.
 */
export function resolveDownloadUrl(downloadUrl, fileName) {
  return `${downloadUrl}${encodeURIComponent(fileName)}`;
}

/**
 * Downloads a level set.
 *
 * @param {string} downloadUrl Value of the `Download URL` header field.
 * @param {string} fileName e.g. `Reflexive B Sides.RicochetI`.
 * @param {ClientOptions} [options] Request options.
 * @returns {Promise<{ url: string; data: Uint8Array }>} Final URL (after redirects) and bytes.
 */
export async function downloadLevelSet(downloadUrl, fileName, options = {}) {
  const url = resolveDownloadUrl(downloadUrl, fileName);
  const response = await send(url, {
    headers: options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent },
    timeout: options.timeout,
  });

  return { url: response.url, data: response.body };
}

/**
 * Parses the `CWebResponse` document returned by `Submit URL`.
 *
 * @param {string} text Raw response body.
 * @returns {{ success: boolean; error: string; raw: string }} The parsed response.
 */
export function parseWebResponse(text) {
  const success = /^\s*Success=(\d+)\s*$/m.exec(text);
  const error = /^\s*ErrorMessage=(.*)$/m.exec(text);

  return {
    success: success !== null && success[1] === '1',
    error: error === null ? '' : error[1].trim(),
    raw: text,
  };
}

/**
 * Uploads a level set through the `Submit URL` form.
 *
 * @param {string} submitUrl Value of the `Submit URL` header field.
 * @param {{ fileName: string; data: Uint8Array; sessionId?: string }} file File to upload.
 * @param {ClientOptions} [options] Request options.
 * @returns {Promise<{ success: boolean; error: string; raw: string }>} The parsed response.
 */
export async function submitLevelSet(submitUrl, file, options = {}) {
  const boundary = `----CaromInfinity${Date.now().toString(16)}`;
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${file.fileName}"\r\n` +
    'Content-Type: application/octet-stream\r\n\r\n';
  const tail = `\r\n--${boundary}--\r\n`;

  const body = concatBytes([toBytes(head), toBytes(file.data), toBytes(tail)]);

  const response = await send(submitUrl, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      ...(options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent }),
    },
    timeout: options.timeout,
  });

  return parseWebResponse(decodeBytes(response.body));
}

/**
 * One rating row.
 *
 * @typedef {object} RatingRow
 * @property {string} playerName Player name.
 * @property {string} levelSetName Level set being rated.
 * @property {number} [overall] 2-15, or `0` for "not rated".
 * @property {number} [fun] 2-15, or `0` for "not rated".
 * @property {number} [graphics] 2-15, or `0` for "not rated".
 * @property {string[]} [tags]
 * @property {number} [percentComplete] 1-100.
 */

/**
 * Builds the `ratings` field of the `Rate URL` form.
 *
 * The server parses it as a CSV with a fixed header and rejects the whole
 * upload when a row has more than seven fields, so the fields are validated
 * here first.
 *
 * @param {RatingRow[]} rows Rows to serialise.
 * @returns {string} The CSV document.
 * @throws {Error} When a row cannot be represented in the format.
 */
export function buildRatingsCsv(rows) {
  const header =
    'player_name,roundset_name,overall_rating,fun_rating,graphics_rating,tags,percent_complete';
  const lines = [header];

  for (const row of rows) {
    if (row.playerName.length === 0 || row.playerName.length > 13) {
      throw new Error('buildRatingsCsv: the player name must be 1-13 characters long.');
    }

    if (row.levelSetName.length === 0) {
      throw new Error('buildRatingsCsv: the level set name is required.');
    }

    const percent = row.percentComplete ?? 100;
    if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
      throw new Error('buildRatingsCsv: percent complete must be an integer between 1 and 100.');
    }

    const fields = [
      row.playerName,
      row.levelSetName,
      String(row.overall ?? 0),
      String(row.fun ?? 0),
      String(row.graphics ?? 0),
      (row.tags ?? []).join(';'),
      String(percent),
    ];

    if (fields.some((field) => field.includes(','))) {
      throw new Error('buildRatingsCsv: fields cannot contain a comma.');
    }

    lines.push(fields.join(','));
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Uploads player ratings through the `Rate URL` form.
 *
 * @param {string} rateUrl Value of the `Rate URL` header field.
 * @param {RatingRow[]} rows Rows to upload.
 * @param {ClientOptions} [options] Request options.
 * @returns {Promise<{ status: number; body: string }>} The parsed response.
 */
export async function syncRatings(rateUrl, rows, options = {}) {
  const body = new URLSearchParams({
    action: 'update',
    SessionID: options.sessionId ?? '',
    ratings: buildRatingsCsv(rows),
  }).toString();

  const response = await send(rateUrl, {
    method: 'POST',
    body: toBytes(body),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent }),
    },
    timeout: options.timeout,
  });

  return { status: response.status, body: decodeBytes(response.body) };
}
