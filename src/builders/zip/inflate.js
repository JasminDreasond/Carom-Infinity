/**
 * Raw DEFLATE, which is what a ZIP entry stores.
 *
 * The reader is the same everywhere, so the one line that is not — the
 * decompressor — lives behind the `browser` condition of `package.json`:
 * `node:zlib` on the server, `DecompressionStream` in a tab.
 *
 * @module builders/zip/inflate
 */

import { inflateRawSync } from 'node:zlib';

/**
 * Inflates a raw DEFLATE stream.
 *
 * @param {Buffer} bytes Compressed bytes.
 * @returns {Promise<Buffer>} The inflated bytes.
 */
export async function inflateRaw(bytes) {
  return inflateRawSync(bytes);
}
