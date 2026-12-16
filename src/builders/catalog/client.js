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
 * The transport is `node:https` rather than the global `fetch` so the family
 * can be pinned: the gateway publishes an AAAA record that never completes the
 * TLS handshake, and Node's happy eyeballs waits for the connect timeout
 * instead of falling back to the (working) IPv4 address.
 *
 * @module builders/catalog/client
 */

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { VERSION } from '../../utils/version.mjs';

/**
 * `User-Agent` of the retail game. The gateway only accepts `Ricochet *` and
 * `Rebound *` agents on the write endpoints, so the prefix is load-bearing.
 */
export const GAME_USER_AGENT = `Ricochet - Carom Infinity API v${VERSION}`;

/** Default timeout of a single request, in milliseconds. */
export const DEFAULT_TIMEOUT = 30_000;

/** Maximum number of redirects followed before giving up. */
const MAX_REDIRECTS = 5;

/**
 * @typedef {object} ClientOptions
 * @property {string} [sessionId] Value of the `SessionID` header field.
 * @property {string} [userAgent] Override the game user agent (tests).
 * @property {number} [timeout] Per-request timeout in milliseconds.
 */

/**
 * @typedef {object} HttpResponse
 * @property {number} status
 * @property {string} url Final URL, after the redirects.
 * @property {Buffer} body
 */

/**
 * Issues a single request with a fixed IP family.
 *
 * @param {URL} target
 * @param {import('node:http').RequestOptions} options
 * @param {Buffer | undefined} payload
 * @param {number} timeout
 * @returns {Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Buffer }>}
 */
function once(target, options, payload, timeout) {
  return new Promise((resolve, reject) => {
    const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = request(target, options, (res) => {
      /** @type {Buffer[]} */
      const chunks = [];

      res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) });
      });
    });

    req.setTimeout(timeout, () => {
      req.destroy(new Error(`${options.method ?? 'GET'} ${target} timed out after ${timeout} ms`));
    });

    req.on('error', reject);

    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/**
 * Performs a single HTTP(S) request, following redirects.
 *
 * The first attempt lets the resolver pick the address; if it times out the
 * request is retried over IPv4 only, which is what makes the gateway work on
 * hosts that publish an unreachable AAAA record.
 *
 * @param {string} url
 * @param {{ method?: string; headers?: Record<string, string>; body?: Buffer | string; timeout?: number; redirects?: number }} [options]
 * @returns {Promise<HttpResponse>}
 * @throws {Error} When the request fails or the server answers with a non-2xx status.
 */
async function send(url, options = {}) {
  const { method = 'GET', headers = {}, body, timeout = DEFAULT_TIMEOUT, redirects = 0 } = options;

  const target = new URL(url);
  const payload = body === undefined ? undefined : Buffer.from(body);

  /** @type {import('node:http').RequestOptions} */
  const requestOptions = {
    method,
    headers: {
      'User-Agent': GAME_USER_AGENT,
      ...(payload === undefined ? {} : { 'Content-Length': String(payload.length) }),
      ...headers,
    },
  };

  let response;

  try {
    response = await once(target, requestOptions, payload, timeout);
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;

    if (code !== 'ETIMEDOUT' && code !== 'EAI_AGAIN' && code !== 'ENETUNREACH') throw error;

    response = await once(target, { ...requestOptions, family: 4 }, payload, timeout);
  }

  const { status, headers: responseHeaders } = response;
  const location = responseHeaders.location;

  if (status >= 300 && status < 400 && location !== undefined) {
    if (redirects >= MAX_REDIRECTS) {
      throw new Error(`Too many redirects while fetching ${url}`);
    }

    return send(new URL(location, target).toString(), { ...options, redirects: redirects + 1 });
  }

  if (status < 200 || status >= 300) {
    throw new Error(`${method} ${url} failed with HTTP ${status}`);
  }

  return { status, url: target.toString(), body: response.body };
}

/**
 * Downloads the raw catalog document.
 *
 * The game sends a `POST` with no body; the `GET` variant exists for debugging
 * and is what the CLI uses, because it is cacheable and idempotent.
 *
 * @param {string} url `Catalog URL`.
 * @param {ClientOptions} [options]
 * @returns {Promise<Buffer>} The raw Windows-1252 document.
 */
export async function fetchCatalog(url, options = {}) {
  const response = await send(url, {
    headers: options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent },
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
 * @returns {string}
 */
export function resolveDownloadUrl(downloadUrl, fileName) {
  return `${downloadUrl}${encodeURIComponent(fileName)}`;
}

/**
 * Downloads a level set.
 *
 * @param {string} downloadUrl Value of the `Download URL` header field.
 * @param {string} fileName e.g. `Reflexive B Sides.RicochetI`.
 * @param {ClientOptions} [options]
 * @returns {Promise<{ url: string; data: Buffer }>} Final URL (after redirects) and bytes.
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
 * @param {string} text
 * @returns {{ success: boolean; error: string; raw: string }}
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
 * @param {{ fileName: string; data: Buffer; sessionId?: string }} file
 * @param {ClientOptions} [options]
 * @returns {Promise<{ success: boolean; error: string; raw: string }>}
 */
export async function submitLevelSet(submitUrl, file, options = {}) {
  const boundary = `----CaromInfinity${Date.now().toString(16)}`;
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${file.fileName}"\r\n` +
    'Content-Type: application/octet-stream\r\n\r\n';
  const tail = `\r\n--${boundary}--\r\n`;

  const body = Buffer.concat([Buffer.from(head, 'latin1'), file.data, Buffer.from(tail, 'latin1')]);

  const response = await send(submitUrl, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      ...(options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent }),
    },
    timeout: options.timeout,
  });

  return parseWebResponse(response.body.toString('latin1'));
}

/**
 * @typedef {object} RatingRow
 * @property {string} playerName
 * @property {string} levelSetName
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
 * @param {RatingRow[]} rows
 * @returns {string}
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
 * @param {RatingRow[]} rows
 * @param {ClientOptions} [options]
 * @returns {Promise<{ status: number; body: string }>}
 */
export async function syncRatings(rateUrl, rows, options = {}) {
  const body = new URLSearchParams({
    action: 'update',
    SessionID: options.sessionId ?? '',
    ratings: buildRatingsCsv(rows),
  }).toString();

  const response = await send(rateUrl, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(options.userAgent === undefined ? {} : { 'User-Agent': options.userAgent }),
    },
    timeout: options.timeout,
  });

  return { status: response.status, body: response.body.toString('latin1') };
}
