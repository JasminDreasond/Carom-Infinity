import { readFileSync } from 'node:fs';

import { gameUserAgent } from '#utils/user-agent.js';

/**
 * Reads `version` straight from the manifest, so the agent never drifts from the
 * released package.
 *
 * @returns {string} The `version` field of the root `package.json`.
 * @throws {Error} When the manifest is missing or has no version.
 */
function readVersion() {
  const manifest = new URL('../../package.json', import.meta.url);
  const { version } = JSON.parse(readFileSync(manifest, 'utf8'));

  if (typeof version !== 'string' || version.length === 0) {
    throw new Error(`${manifest.pathname} has no "version" field.`);
  }

  return version;
}

/**
 * Version of this package, mirroring `package.json`.
 *
 * @type {string} The semantic version read from `package.json`.
 */
export const VERSION = readVersion();

/**
 * `User-Agent` of the retail game. The gateway only accepts `Ricochet *` and
 * `Rebound *` agents on the write endpoints, so the prefix is load-bearing.
 */
export const GAME_USER_AGENT = gameUserAgent(VERSION);
