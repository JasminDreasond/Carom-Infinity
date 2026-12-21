/**
 * The level server's HTTP transport, minus the platform.
 *
 * The gateway is reached from two very different runtimes:
 *
 * | Runtime | Module                                       | Transport                |
 * | :------ | :------------------------------------------- | :----------------------- |
 * | Node    | [`transport.node.js`](transport.node.js)     | `node:http(s)`           |
 * | Browser | [`transport.browser.js`](transport.browser.js) | `fetch`                |
 *
 * Node is not a detail here: the gateway publishes an AAAA record that never
 * completes the TLS handshake, so the Node side has to pin the IP family and
 * cannot use `fetch` (whose happy eyeballs waits for the connect timeout
 * instead of falling back to IPv4). The browser cannot pin anything, so it
 * uses `fetch` and lets the platform decide.
 *
 * Both modules export the same `send()` and are wired through the `imports`
 * field of `package.json`, which is the only place that knows which one a
 * runtime gets:
 *
 * ```js
 * import { send } from '#builders/catalog/transport';
 * ```
 *
 * The specifier has no extension on purpose: `#builders/catalog/transport` is
 * the platform-specific module, while `#builders/catalog/transport.js` (with
 * the extension) is this file. Everything shared by the two — the limits, the
 * byte helpers and the error a non-2xx response throws — lives here, so the
 * two transports cannot drift.
 *
 * @module builders/catalog/transport
 */

/** Default timeout of a single request, in milliseconds. */
export const DEFAULT_TIMEOUT = 30_000;

/** Maximum number of redirects followed before giving up. */
export const MAX_REDIRECTS = 5;

/**
 * One request, as the client builds it.
 *
 * @typedef {object} TransportRequest
 * @property {string} [method] HTTP method; `GET` when omitted.
 * @property {Record<string, string>} [headers] Request headers.
 * @property {Uint8Array} [body] Request body, if any.
 * @property {number} [timeout] Timeout of the whole request, in milliseconds.
 */

/**
 * One buffered response.
 *
 * @typedef {object} TransportResponse
 * @property {number} status HTTP status code.
 * @property {string} url Final URL, after the redirects.
 * @property {Uint8Array} body Response body.
 */

/**
 * A `send()` implementation, as exported by the platform modules.
 *
 * @typedef {(url: string, request?: TransportRequest) => Promise<TransportResponse>} Transport
 */

/**
 * The body of a request, as either a string or bytes.
 *
 * @param {string | Uint8Array | ArrayBuffer} body Value to normalise.
 * @returns {Uint8Array} The bytes.
 */
export function toBytes(body) {
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);

  return new Uint8Array(/** @type {ArrayLike<number>} */ (body));
}

/**
 * Joins byte arrays, which is how the multipart body is built without
 * `Buffer` (and therefore in both runtimes).
 *
 * @param {Uint8Array[]} chunks Pieces to join.
 * @returns {Uint8Array} One array with every piece, in order.
 */
export function concatBytes(chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const out = new Uint8Array(length);

  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }

  return out;
}

/**
 * Decodes a response body as the legacy code page the gateway answers with.
 *
 * @param {Uint8Array} body Bytes to decode.
 * @returns {string} The decoded text.
 */
export function decodeBytes(body) {
  return new TextDecoder('windows-1252').decode(body);
}

/**
 * The error a response outside `2xx` becomes.
 *
 * The message is what the CLI prints, so it names the method, the URL and the
 * status: that triple is the whole report a failed download gets.
 *
 * @param {string} method HTTP method of the request.
 * @param {string} url URL of the request.
 * @param {number} status Status the server answered with.
 * @returns {Error} The error to throw.
 */
export function httpError(method, url, status) {
  return new Error(`${method} ${url} failed with HTTP ${status}`);
}
