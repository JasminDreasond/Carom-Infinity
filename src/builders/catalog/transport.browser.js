/**
 * The level server's HTTP transport, on top of `fetch`.
 *
 * This is the module `#builders/catalog/transport` resolves to in a browser
 * (and in a Tauri window, which is the same runtime). It is the whole reason
 * the client is split in three: the game has to be able to refresh the
 * catalog from the level browser without a Node process around it.
 *
 * Two things the platform decides for us:
 *
 * - **Redirects** are followed by `fetch` itself, so {@link send} never sees a
 *   `3xx` and `MAX_REDIRECTS` does not apply.
 * - **`User-Agent`** is a forbidden header name: a tab sends its own and
 *   silently drops ours.
 *
 * The desktop window is the exception, and the reason this module has two
 * backends. Inside Tauri the request goes through
 * [`@tauri-apps/plugin-http`](https://v2.tauri.app/plugin/http-client/), which
 * hands the request to Rust: it is not subject to the CORS model, and it can
 * set `User-Agent` like the game does — which is exactly what the gateway
 * wants, because it only answers an agent that starts with `Ricochet ` or
 * `Rebound `.
 *
 * The choice is made at runtime, once, the first time a request is sent: the
 * same bundle is served to a tab and to the window, so it cannot be a build
 * time one.
 *
 * @module builders/catalog/transport.browser
 */

import { gameUserAgent } from '#utils/user-agent.js';
import { DEFAULT_TIMEOUT, httpError } from '#builders/catalog/transport.js';

/**
 * What a request is sent with.
 *
 * @typedef {object} Backend
 * @property {typeof fetch} fetch `fetch` to send it with.
 * @property {Record<string, string>} headers Headers the backend is allowed to set.
 */

/**
 * The backend of this runtime, detected once.
 *
 * @type {Promise<Backend> | undefined}
 */
let backend;

/**
 * Finds the `fetch` this runtime should use.
 *
 * `@tauri-apps/plugin-http` is a `fetch` with the same signature, so the rest
 * of the module does not care which one it got.
 *
 * @returns {Promise<Backend>} The backend.
 */
async function detect() {
  const { isTauri } = await import('@tauri-apps/api/core');

  if (!isTauri()) return { fetch: globalThis.fetch.bind(globalThis), headers: {} };

  const [{ fetch }, { getVersion }] = await Promise.all([
    import('@tauri-apps/plugin-http'),
    import('@tauri-apps/api/app'),
  ]);

  return { fetch, headers: { 'User-Agent': gameUserAgent(await getVersion()) } };
}

/**
 * The backend of this runtime.
 *
 * @returns {Promise<Backend>} The backend, detected on first use.
 */
function client() {
  backend ??= detect();

  return backend;
}

/**
 * Performs a single HTTP(S) request.
 *
 * @param {string} url URL to request.
 * @param {import('#builders/catalog/transport.js').TransportRequest} [request] Request options.
 * @returns {Promise<import('#builders/catalog/transport.js').TransportResponse>} The response.
 * @throws {Error} When the request fails or the server answers with a non-2xx status.
 */
export async function send(url, request = {}) {
  const { method = 'GET', headers = {}, body, timeout = DEFAULT_TIMEOUT } = request;
  const runtime = await client();

  const response = await runtime.fetch(url, {
    method,
    headers: { ...runtime.headers, ...headers },
    body: body === undefined ? undefined : new Uint8Array(body),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  });

  if (!response.ok) throw httpError(method, url, response.status);

  return {
    status: response.status,
    url: response.url,
    body: new Uint8Array(await response.arrayBuffer()),
  };
}
