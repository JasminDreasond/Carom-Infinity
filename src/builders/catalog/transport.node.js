/**
 * The level server's HTTP transport, on top of `node:http` / `node:https`.
 *
 * This is the module `#builders/catalog/transport` resolves to in Node (see
 * [`transport.js`](transport.js)). It is not the global `fetch` on purpose:
 *
 * - the gateway publishes an AAAA record that never completes the TLS
 *   handshake, and Node's happy eyeballs waits for the connect timeout instead
 *   of falling back to the (working) IPv4 address, so the first attempt is
 *   retried with `family: 4`;
 * - the `User-Agent` has to be the retail game's, and a `fetch` implementation
 *   is free to drop a header the platform considers forbidden.
 *
 * Everything else — the limits, the byte helpers, the error — comes from
 * [`transport.js`](transport.js), so the browser transport cannot drift.
 *
 * @module builders/catalog/transport.node
 */

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

import { GAME_USER_AGENT } from '#utils/version.mjs';
import { DEFAULT_TIMEOUT, MAX_REDIRECTS, httpError } from '#builders/catalog/transport.js';

/**
 * Issues a single request with a fixed IP family.
 *
 * @param {URL} target URL to request.
 * @param {import('node:http').RequestOptions} options Request options.
 * @param {Uint8Array | undefined} payload Request body, if any.
 * @param {number} timeout Timeout in milliseconds.
 * @returns {Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Uint8Array }>} The response.
 */
function once(target, options, payload, timeout) {
  return new Promise((resolve, reject) => {
    const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = request(target, options, (res) => {
      /** @type {Buffer[]} */
      const chunks = [];

      res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => {
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
    });

    req.setTimeout(timeout, () => {
      req.destroy(new Error(`${options.method ?? 'GET'} ${target} timed out after ${timeout} ms`));
    });

    req.on('error', reject);

    if (payload !== undefined) req.write(Buffer.from(payload));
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
 * @param {string} url URL to request.
 * @param {import('#builders/catalog/transport.js').TransportRequest} [request] Request options.
 * @param {number} [redirects] Redirects followed so far.
 * @returns {Promise<import('#builders/catalog/transport.js').TransportResponse>} The response.
 * @throws {Error} When the request fails or the server answers with a non-2xx status.
 */
export async function send(url, request = {}, redirects = 0) {
  const { method = 'GET', headers = {}, body, timeout = DEFAULT_TIMEOUT } = request;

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

    return send(new URL(location, target).toString(), request, redirects + 1);
  }

  if (status < 200 || status >= 300) {
    throw httpError(method, url, status);
  }

  return { status, url: target.toString(), body: response.body };
}
