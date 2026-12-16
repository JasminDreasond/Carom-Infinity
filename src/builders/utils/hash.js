import { readFile } from 'node:fs/promises';

/**
 * Hash-based comparison helpers.
 *
 * This module is the **only** place in the project allowed to hash data, and it
 * is implemented exclusively on top of the Web Crypto API
 * (`globalThis.crypto.subtle.digest`). There is no `node:crypto` fallback on
 * purpose: the same code has to run in Node and in the browser, and a single
 * implementation means a single digest format everywhere.
 *
 * Every helper is asynchronous because `crypto.subtle.digest()` is
 * promise-based. The comparison is **content based**: two files are equal when
 * their digests match, regardless of where they live on disk.
 *
 * @module utils/hash
 */

/** Algorithm used when the caller does not pick one. */
export const DEFAULT_HASH_ALGORITHM = 'sha256';

/**
 * Result of a digest comparison.
 *
 * @typedef {object} HashComparison
 * @property {boolean} equal Whether both inputs produced the same digest.
 * @property {string} algorithm Algorithm used to hash both inputs.
 * @property {string} source Hex digest of the first input.
 * @property {string} target Hex digest of the second input.
 */

/**
 * Translates a `node:crypto` style name into the one Web Crypto expects
 * (`sha256` -> `SHA-256`).
 *
 * @param {string} algorithm Hash name, `node:crypto` style.
 * @returns {string} The Web Crypto algorithm name.
 * @throws {TypeError} When `algorithm` is not a non-empty string.
 */
function toWebCryptoName(algorithm) {
  if (typeof algorithm !== 'string' || algorithm.length === 0) {
    throw new TypeError('hash: "algorithm" must be a non-empty string.');
  }

  const upper = algorithm.toUpperCase();
  if (upper.startsWith('SHA') && !upper.includes('-')) {
    return `SHA-${upper.slice(3)}`;
  }

  return upper;
}

/**
 * Returns the Web Crypto implementation.
 *
 * @returns {SubtleCrypto} The Web Crypto implementation.
 * @throws {Error} When the runtime does not expose `crypto.subtle`.
 */
function getSubtle() {
  const webCrypto = globalThis.crypto;

  if (webCrypto === undefined || webCrypto.subtle === undefined) {
    throw new Error(
      'hash: the Web Crypto API (globalThis.crypto.subtle) is not available in this runtime.',
    );
  }

  return webCrypto.subtle;
}

/**
 * Encodes an ArrayBuffer as a lowercase hex string.
 *
 * @param {ArrayBuffer} buffer Bytes to encode.
 * @returns {string} Lowercase hex digest.
 */
function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Normalises the accepted binary inputs into a `Uint8Array` backed by a plain
 * `ArrayBuffer` (what `crypto.subtle.digest()` expects).
 *
 * @param {unknown} value Value to normalise.
 * @param {string} name Parameter name used in the error message.
 * @returns {Uint8Array<ArrayBuffer>} The bytes to hash.
 * @throws {TypeError} When `value` is not binary data.
 */
function toBytes(value, name) {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);

  throw new TypeError(`hash: "${name}" must be a Buffer, Uint8Array or ArrayBuffer.`);
}

/**
 * Hashes an in-memory buffer.
 *
 * @param {Uint8Array | ArrayBuffer} data Bytes to hash.
 * @param {string} [algorithm] Any Web Crypto digest name (default: `sha256`).
 * @returns {Promise<string>} Lowercase hex digest.
 * @throws {TypeError} When `data` is not binary data.
 */
export async function hashBuffer(data, algorithm = DEFAULT_HASH_ALGORITHM) {
  const bytes = toBytes(data, 'data');
  const digest = await getSubtle().digest(toWebCryptoName(algorithm), bytes);

  return toHex(digest);
}

/**
 * Hashes a string as UTF-8.
 *
 * @param {string} text Text to hash.
 * @param {string} [algorithm] Any Web Crypto digest name (default: `sha256`).
 * @returns {Promise<string>} Lowercase hex digest.
 * @throws {TypeError} When `text` is not a string.
 */
export async function hashText(text, algorithm = DEFAULT_HASH_ALGORITHM) {
  if (typeof text !== 'string') {
    throw new TypeError('hashText: "text" must be a string.');
  }

  return hashBuffer(new TextEncoder().encode(text), algorithm);
}

/**
 * Reads a file and hashes its contents.
 *
 * @param {string} file Absolute path of the file to hash.
 * @param {string} [algorithm] Any Web Crypto digest name (default: `sha256`).
 * @returns {Promise<string>} Lowercase hex digest.
 * @throws {TypeError} When `file` is not a non-empty string.
 */
export async function hashFile(file, algorithm = DEFAULT_HASH_ALGORITHM) {
  if (typeof file !== 'string' || file.length === 0) {
    throw new TypeError('hashFile: "file" must be a non-empty string.');
  }

  return hashBuffer(await readFile(file), algorithm);
}

/**
 * Compares two buffers by digest.
 *
 * @param {Uint8Array | ArrayBuffer} a First buffer.
 * @param {Uint8Array | ArrayBuffer} b Second buffer.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<HashComparison>} The comparison result.
 */
export async function compareBuffers(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  const [source, target] = await Promise.all([hashBuffer(a, algorithm), hashBuffer(b, algorithm)]);

  return { equal: source === target, algorithm, source, target };
}

/**
 * Compares two strings by digest.
 *
 * @param {string} a First string.
 * @param {string} b Second string.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<HashComparison>} The comparison result.
 */
export async function compareText(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  const [source, target] = await Promise.all([hashText(a, algorithm), hashText(b, algorithm)]);

  return { equal: source === target, algorithm, source, target };
}

/**
 * Compares two files by digest. Both files are hashed concurrently.
 *
 * @param {string} a First file.
 * @param {string} b Second file.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<HashComparison>} The comparison result.
 */
export async function compareFiles(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  const [source, target] = await Promise.all([hashFile(a, algorithm), hashFile(b, algorithm)]);

  return { equal: source === target, algorithm, source, target };
}

/**
 * Compares two buffers by digest.
 *
 * @param {Uint8Array | ArrayBuffer} a First buffer.
 * @param {Uint8Array | ArrayBuffer} b Second buffer.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<boolean>} `true` when both buffers hash to the same digest.
 */
export async function buffersMatch(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  return (await compareBuffers(a, b, algorithm)).equal;
}

/**
 * Compares two strings by digest.
 *
 * @param {string} a First string.
 * @param {string} b Second string.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<boolean>} `true` when both strings hash to the same digest.
 */
export async function textsMatch(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  return (await compareText(a, b, algorithm)).equal;
}

/**
 * Compares two files by digest.
 *
 * @param {string} a First file.
 * @param {string} b Second file.
 * @param {string} [algorithm] Digest algorithm.
 * @returns {Promise<boolean>} `true` when both files hash to the same digest.
 */
export async function filesMatch(a, b, algorithm = DEFAULT_HASH_ALGORITHM) {
  return (await compareFiles(a, b, algorithm)).equal;
}

/**
 * Shortens a hex digest for console output.
 *
 * @param {string} digest Hex digest.
 * @param {number} [length] Maximum length (minimum 4).
 * @returns {string} The shortened digest.
 */
export function shortHash(digest, length = 12) {
  return digest.slice(0, Math.max(4, length));
}
