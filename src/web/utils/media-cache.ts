/**
 * Shared object URL cache for every media asset the client loads.
 *
 * Every `Blob` the client turns into a `blob:` URL (sprites, audio, movies,
 * fonts, preloaded images) goes through this module. `TinyMediaCache` owns the
 * `URL.createObjectURL()` / `URL.revokeObjectURL()` pair, reference-counts the
 * consumers of each key and only releases the object URL when the last one
 * calls {@link releaseMedia}. That keeps a screen from revoking a URL another
 * part of the client is still rendering and makes the lifetime of every blob
 * explicit.
 *
 * @module web/utils/media-cache
 */

import TinyMediaCache from 'tiny-essentials/libs/html/loader/utils/TinyMediaCache.js';

/**
 * Cache shared by the whole client.
 *
 * `AUTO` frees the entry as soon as the last reference is released. The
 * limits are only a safety net: a normal boot stays far below them.
 */
export const mediaCache = new TinyMediaCache({
  maxItems: 4096,
  maxBytes: 512 * 1024 * 1024,
  strategy: TinyMediaCache.Strategy.AUTO,
});

/**
 * Caches a blob and returns its shared object URL.
 *
 * Calling it twice with the same key reuses the existing object URL and
 * increments its reference count. Every call must be paired with
 * {@link releaseMedia}.
 *
 * @param key Stable cache key (prefix it by asset kind, e.g. `sprite:...`).
 * @param blob Blob to expose as an object URL.
 * @param metadata Optional metadata kept with the cache entry.
 * @returns The shared `blob:` URL.
 */
export function cacheMedia(
  key: string,
  blob: Blob,
  metadata: Record<string, unknown> = {},
): string {
  const existing = mediaCache.peek(key);

  if (existing !== null) {
    mediaCache.acquire(key);

    return existing.objectUrl;
  }

  const entry = mediaCache.set(key, blob, false, metadata);

  mediaCache.acquire(key);

  return entry.objectUrl;
}

/**
 * Caches raw bytes and returns their shared object URL.
 *
 * @param key Stable cache key.
 * @param bytes Raw file bytes.
 * @param type MIME type of the blob.
 * @param metadata Optional metadata kept with the cache entry.
 * @returns The shared `blob:` URL.
 */
export function cacheMediaBytes(
  key: string,
  bytes: Uint8Array,
  type: string,
  metadata: Record<string, unknown> = {},
): string {
  return cacheMedia(key, new Blob([new Uint8Array(bytes)], { type }), metadata);
}

/**
 * Reads the shared object URL of a cached entry without acquiring it.
 *
 * @param key Cache key.
 * @returns The object URL, or `undefined` when the key is not cached.
 */
export function getMediaUrl(key: string): string | undefined {
  return mediaCache.peek(key)?.objectUrl;
}

/**
 * Releases one reference to a cached entry, revoking its object URL when the
 * last consumer is gone.
 *
 * @param key Cache key previously passed to {@link cacheMedia}.
 * @returns Nothing.
 */
export function releaseMedia(key: string): void {
  if (mediaCache.has(key)) mediaCache.release(key);
}

/**
 * Drops every cached entry and revokes all object URLs.
 *
 * @returns Nothing.
 */
export function clearMediaCache(): void {
  mediaCache.clear();
}
