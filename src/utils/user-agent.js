/**
 * The `User-Agent` the gateway expects, without a runtime attached.
 *
 * The value is built from the version of the application, and the two runtimes
 * read that version in very different ways: Node from `package.json`, the
 * window from the Tauri app itself. Keeping the format here is what stops the
 * two from drifting, because the gateway only answers an agent that starts with
 * `Ricochet ` or `Rebound `.
 *
 * @param {string} version Version of the application.
 * @returns {string} The `User-Agent` of the retail game.
 */
export function gameUserAgent(version) {
  return `Ricochet - Carom Infinity API v${version}`;
}
