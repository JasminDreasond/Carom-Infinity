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

/** Loads already in flight, so concurrent callers share one read. */
const pending = new Map<string, Promise<string>>();

/**
 * Takes a reference to a cached entry, if it exists.
 *
 * @param key Cache key.
 * @returns The shared object URL, or `undefined` when the key is absent.
 */
function acquireCached(key: string): string | undefined {
  const existing = mediaCache.peek(key);

  if (existing === null) return undefined;

  mediaCache.acquire(key);

  return existing.objectUrl;
}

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
 * Shared cache-first loader. It checks the cache before running `load` and
 * deduplicates concurrent reads of the same key.
 *
 * @param key Cache key.
 * @param load Loader called only on a cache miss.
 * @param store Stores the loaded value and returns its object URL.
 * @returns The shared object URL.
 */
async function loadMedia<T>(
  key: string,
  load: () => Promise<T>,
  store: (value: T) => string,
): Promise<string> {
  const cached = acquireCached(key);

  if (cached !== undefined) return cached;

  const inFlight = pending.get(key);

  if (inFlight !== undefined) {
    await inFlight;
    const acquired = acquireCached(key);

    if (acquired !== undefined) return acquired;
  }

  const promise = (async () => {
    const value = await load();

    return store(value);
  })();

  pending.set(key, promise);

  try {
    return await promise;
  } finally {
    pending.delete(key);
  }
}

/**
 * Loads raw bytes through the cache. The loader is not called when the key is
 * already cached.
 *
 * @param key Cache key.
 * @param type MIME type of the blob.
 * @param loader Loads the bytes on a cache miss.
 * @param metadata Optional metadata kept with the cache entry.
 * @returns The shared `blob:` URL.
 */
export async function loadMediaBytes(
  key: string,
  type: string,
  loader: () => Promise<Uint8Array>,
  metadata: Record<string, unknown> = {},
): Promise<string> {
  return loadMedia(key, loader, (bytes) => cacheMediaBytes(key, bytes, type, metadata));
}

/**
 * Loads a blob through the cache. The loader is not called when the key is
 * already cached.
 *
 * @param key Cache key.
 * @param loader Loads the blob on a cache miss.
 * @param metadata Optional metadata kept with the cache entry.
 * @returns The cached blob.
 */
export async function loadMediaBlob(
  key: string,
  loader: () => Promise<Blob>,
  metadata: Record<string, unknown> = {},
): Promise<Blob> {
  await loadMedia(key, loader, (blob) => cacheMedia(key, blob, metadata));

  const blob = getMediaBlob(key);

  if (blob === undefined) throw new Error(`media-cache: ${key} was not cached.`);

  return blob;
}

/**
 * Reads the cached blob without acquiring a reference.
 *
 * @param key Cache key.
 * @returns The blob, or `undefined` when the key is not cached.
 */
export function getMediaBlob(key: string): Blob | undefined {
  return mediaCache.peek(key)?.blob;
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
