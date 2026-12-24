/**
 * Looks up sprites of the dump by their path.
 *
 * The sprite manifest drops the leading `Resources/` folder and the extension,
 * so the UI names the art it wants (`Splash Screens/Splash`) and this module
 * finds the key the manifest actually uses.
 *
 * @module web/utils/sprites
 */

import type { Game } from '#api/Game.js';

/** Normalizes a sprite key for a case-insensitive comparison. */
function normalize(key: string): string {
  return key
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^resources\//i, '')
    .replace(/\.(png|jpe?g|webp)$/i, '')
    .toLowerCase();
}

/**
 * Finds the manifest key of a sprite.
 *
 * @param game Game whose sprite manifest is searched.
 * @param name Path of the sprite below `Resources/`, without the extension.
 * @returns The manifest key, or `undefined` when the dump has no such sprite.
 */
export async function findSpriteKey(game: Game, name: string): Promise<string | undefined> {
  const wanted = normalize(name);
  const keys = await game.keys('sprites');

  return (
    keys.find((key) => normalize(key) === wanted) ??
    keys.find((key) => normalize(key).endsWith(`/${wanted}`))
  );
}

/** Size and frame count of a sprite sequence. */
export interface SpriteFrameInfo {
  /** Width of one frame, in pixels. */
  readonly width: number;
  /** Height of one frame, in pixels. */
  readonly height: number;
  /** How many frames the horizontal sheet holds. */
  readonly frames: number;
}

/**
 * Reads the first frame of a sprite sequence.
 *
 * @param game Game whose dump holds the sequence.
 * @param key Exact manifest key.
 * @returns The frame size and count, with a safe fallback when the dump has no
 *   sequence metadata for the key.
 */
export async function spriteFrameInfo(game: Game, key: string): Promise<SpriteFrameInfo> {
  try {
    const document = await game.document('sprites', key);
    const list = document?.metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
    const frames = Array.isArray(list) ? list : list === undefined ? [] : [list];
    const first = frames[0];

    if (first === undefined) return { width: 21, height: 22, frames: 1 };

    return {
      frames: Math.max(1, frames.length),
      width: Math.max(1, Number(first.Right ?? 21) - Number(first.Left ?? 0)),
      height: Math.max(1, Number(first.Bottom ?? 22) - Number(first.Top ?? 0)),
    };
  } catch {
    return { width: 21, height: 22, frames: 1 };
  }
}

/**
 * Creates a `blob:` URL for a sprite key already present in the manifest.
 *
 * @param game Game whose sprite manifest is searched.
 * @param key Exact manifest key.
 * @returns The URL, or `undefined` when the sprite cannot be read.
 */
export async function spriteUrlByKey(game: Game, key: string): Promise<string | undefined> {
  try {
    const bytes = await game.sprite(key);

    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
  } catch {
    return undefined;
  }
}

/**
 * Creates a `blob:` URL for a sprite, when the dump has it.
 *
 * @param game Game whose sprite manifest is searched.
 * @param name Path of the sprite below `Resources/`, without the extension.
 * @returns The URL, or `undefined` when the sprite is missing.
 */
export async function spriteUrl(game: Game, name: string): Promise<string | undefined> {
  const key = await findSpriteKey(game, name);

  return key === undefined ? undefined : spriteUrlByKey(game, key);
}
