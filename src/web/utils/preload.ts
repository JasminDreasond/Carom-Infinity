/**
 * Loads the assets the menu needs before the first frame.
 *
 * Cursors come first, then every menu sprite and the official font families.
 * Keeping the decoded images in the returned maps is the point: once `preload`
 * resolves they are in memory, so opening a menu never waits for a decode.
 *
 * @module web/utils/preload
 */

import type { Game } from '#api/Game.js';

import { t } from '#web/i18n/index.js';
import { logLoad } from '#web/utils/log.js';
import { getMediaUrl, loadMediaBlob, releaseMedia } from '#web/utils/media-cache.js';

/** How many sprites are decoded at the same time. */
const CONCURRENCY = 8;

/** A decoded sprite, kept alive by the preload result. */
export type PreloadedImage = ImageBitmap | HTMLImageElement;

/** Everything the loading screen needs to draw its progress bar. */
export interface PreloadProgress {
  /** What is being loaded right now. */
  readonly label: string;
  /** Items finished so far. */
  readonly loaded: number;
  /** Items to load in total. */
  readonly total: number;
}

/** What was loaded into memory. */
export interface PreloadedAssets {
  /** Cursor sprites, keyed by manifest key. */
  readonly cursors: Map<string, PreloadedImage>;
  /** Menu sprites, keyed by manifest key. */
  readonly menu: Map<string, PreloadedImage>;
}

/** Progress callback accepted by {@link preloadGame}. */
export type PreloadListener = (progress: PreloadProgress) => void;

/** Whether a sprite belongs to the menu. */
function isMenuAsset(key: string): boolean {
  if (key === 'Interface/MouseCursor') return false;
  if (key.startsWith('Interface/Mouse Cursors/')) return false;

  return key.startsWith('Interface/') || key.startsWith('Menu/');
}

/** Decodes a cached blob into memory. */
async function decodeImage(key: string, blob: Blob): Promise<PreloadedImage> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);

  const url = getMediaUrl(key);

  if (url === undefined) throw new Error(`preload: ${key} is not cached.`);

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t('error.spriteDecode')));
    image.src = url;
  });
}

/**
 * Loads one sprite through the shared media cache, so a second preload never
 * reads the same bytes again.
 *
 * @param game Game whose dump holds the sprite.
 * @param key Exact manifest key.
 * @returns The decoded image.
 */
async function loadImage(game: Game, key: string): Promise<PreloadedImage> {
  const cacheKey = `preload:${key}`;
  const blob = await loadMediaBlob(cacheKey, async () => {
    const bytes = await game.sprite(key);

    return new Blob([new Uint8Array(bytes)], { type: 'image/png' });
  });

  try {
    return await decodeImage(cacheKey, blob);
  } finally {
    releaseMedia(cacheKey);
  }
}

/** Runs `worker` over `items`, at most `CONCURRENCY` at a time. */
async function runPool<T>(items: readonly T[], worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;

  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await worker(item);
    }
  });

  await Promise.all(runners);
}

/**
 * Loads cursors, menu sprites and the player save into memory.
 *
 * @param game Game whose assets are loaded.
 * @param onProgress Called as each item finishes.
 * @returns The decoded assets, kept alive by the caller.
 */
export async function preloadGame(
  game: Game,
  onProgress: PreloadListener,
): Promise<PreloadedAssets> {
  const cursors = new Map<string, PreloadedImage>();
  const menu = new Map<string, PreloadedImage>();

  onProgress({ label: t('loading.cursors'), loaded: 0, total: 1 });

  const catalogue = await game.cursors();
  const cursorKeys = catalogue.all.map((cursor) => cursor.sprite);
  const menuKeys = (await game.keys('sprites')).filter(isMenuAsset);
  const total = Math.max(1, cursorKeys.length + menuKeys.length + 1);
  let loaded = 0;

  const step = (label: string): void => {
    loaded += 1;
    onProgress({ label, loaded, total });
  };

  await runPool(cursorKeys, async (key) => {
    const image = await loadImage(game, key);

    cursors.set(key, image);
    step(t('loading.cursor', { name: key.split('/').pop() ?? key }));
  });

  await runPool(menuKeys, async (key) => {
    const image = await loadImage(game, key);

    menu.set(key, image);
    step(t('loading.menu', { name: key.split('/').pop() ?? key }));
  });

  onProgress({ label: t('loading.save'), loaded, total });

  const profile = await game.profile();

  step(
    profile.exists
      ? t('loading.savePlayer', { name: profile.name || t('playerName.placeholder') })
      : t('loading.saveNew'),
  );

  logLoad(
    `preload: ${cursors.size} cursor(s), ${menu.size} menu asset(s), profile ${profile.exists ? 'loaded' : 'empty'}`,
  );

  return { cursors, menu };
}
