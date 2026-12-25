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

import { cacheMediaBytes, releaseMedia } from '#web/utils/media-cache.js';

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
  /** Frames per second declared by the sequence. */
  readonly fps: number;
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
  const sequence = await spriteSequence(game, key);
  const first = sequence?.frames[0];

  if (sequence !== undefined && first !== undefined) {
    return {
      frames: sequence.frames.length,
      width: first.width,
      height: first.height,
      fps: sequence.fps,
    };
  }

  try {
    const document = await game.document('sprites', key);
    const width = Number(document?.sheetW ?? 0);
    const height = Number(document?.sheetH ?? 0);

    if (width > 0 && height > 0) return { width, height, frames: 1, fps: 25 };
  } catch {
    // Fall through to the historical fallback below.
  }

  return { width: 21, height: 22, frames: 1, fps: 25 };
}

/** One frame of a sprite sequence. */
export interface SpriteFrame {
  /** Left edge in the sheet. */
  readonly left: number;
  /** Top edge in the sheet. */
  readonly top: number;
  /** Frame width in pixels. */
  readonly width: number;
  /** Frame height in pixels. */
  readonly height: number;
  /** Horizontal offset from the hotspot to the left edge. */
  readonly offsetX: number;
  /** Vertical offset from the hotspot to the top edge. */
  readonly offsetY: number;
}

/** A sprite sequence with its timing and frames. */
export interface SpriteSequence {
  /** Frames per second (`CSequence.Frames Per Second`). */
  readonly fps: number;
  /**
   * Native sheet width in pixels (`sheetW` from the sprite document, falling
   * back to the frame bounds when the document has no decoded image).
   */
  readonly width: number;
  /**
   * Native sheet height in pixels (`sheetH` from the sprite document, falling
   * back to the frame bounds when the document has no decoded image).
   */
  readonly height: number;
  /** `CSequence.Use Every`: frame stride applied to the sequence. */
  readonly useEvery: number;
  /** `CSequence.Always Include Last Frame`. */
  readonly alwaysIncludeLastFrame: boolean;
  /** `CSequence.Center Hot Spot`. */
  readonly centerHotSpot: boolean;
  /** `CSequence.X Offset` (sequence-space horizontal offset). */
  readonly offsetX: number;
  /** `CSequence.Y Offset` (sequence-space vertical offset). */
  readonly offsetY: number;
  /** Frames in draw order, after applying `Use Every` and `Always Include Last Frame`. */
  readonly frames: readonly SpriteFrame[];
}

/**
 * Reads the frames and timing of a sprite sequence.
 *
 * Every relevant field of the official `CSequence` document is honoured:
 * `Frames Per Second`, `Use Every`, `Always Include Last Frame`,
 * `Center Hot Spot` and `X`/`Y Offset`, plus the native `sheetW`/`sheetH`
 * dimensions of the decoded sheet.
 *
 * @param game Game whose dump holds the sequence.
 * @param key Exact manifest key.
 * @returns The sequence, or `undefined` when the dump has no metadata for it.
 */
export async function spriteSequence(game: Game, key: string): Promise<SpriteSequence | undefined> {
  try {
    const document = await game.document('sprites', key);
    const metadata = document?.metadata ?? document?.data?.metadata;
    const sequence = metadata?.CSequence ?? {};
    const fps = Math.max(1, Number(sequence['Frames Per Second'] ?? 30));
    const useEvery = Math.max(1, Math.floor(Number(sequence['Use Every'] ?? 1)) || 1);
    const alwaysIncludeLastFrame = Number(sequence['Always Include Last Frame'] ?? 0) !== 0;
    const centerHotSpot = Number(sequence['Center Hot Spot'] ?? 0) !== 0;
    const offsetX = Number(sequence['X Offset'] ?? 0);
    const offsetY = Number(sequence['Y Offset'] ?? 0);
    const raw = metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
      (frame): frame is Record<string, unknown> => frame !== null && typeof frame === 'object',
    );

    if (list.length === 0) return undefined;

    const selected = list.filter((_, index) => index % useEvery === 0);

    if (alwaysIncludeLastFrame && (list.length - 1) % useEvery !== 0) {
      selected.push(list[list.length - 1]!);
    }

    const frames = selected.map((frame) => {
      const width = Math.max(1, Number(frame.Right ?? 0) - Number(frame.Left ?? 0));
      const height = Math.max(1, Number(frame.Bottom ?? 0) - Number(frame.Top ?? 0));
      const fallbackX = centerHotSpot ? -width / 2 : 0;
      const fallbackY = centerHotSpot ? -height / 2 : 0;

      return {
        left: Number(frame.Left ?? 0),
        top: Number(frame.Top ?? 0),
        width,
        height,
        offsetX: Number(frame.UpperLeftXOffset ?? fallbackX),
        offsetY: Number(frame.UpperLeftYOffset ?? fallbackY),
      };
    });

    const sheetWidth = Number(document?.sheetW ?? 0);
    const sheetHeight = Number(document?.sheetH ?? 0);

    return {
      fps,
      width:
        sheetWidth > 0 ? sheetWidth : Math.max(...frames.map((frame) => frame.left + frame.width)),
      height:
        sheetHeight > 0
          ? sheetHeight
          : Math.max(...frames.map((frame) => frame.top + frame.height)),
      useEvery,
      alwaysIncludeLastFrame,
      centerHotSpot,
      offsetX,
      offsetY,
      frames,
    };
  } catch {
    return undefined;
  }
}

/**
 * Fits a sequence inside a box and centres its hotspot.
 *
 * @param sequence Sequence to fit.
 * @param width Box width.
 * @param height Box height.
 * @returns The scale and the top-left of the hotspot.
 */
export function fitSprite(
  sequence: SpriteSequence,
  width: number,
  height: number,
): { scale: number; left: number; top: number } {
  const minX = Math.min(...sequence.frames.map((frame) => frame.offsetX));
  const maxX = Math.max(...sequence.frames.map((frame) => frame.offsetX + frame.width));
  const minY = Math.min(...sequence.frames.map((frame) => frame.offsetY));
  const maxY = Math.max(...sequence.frames.map((frame) => frame.offsetY + frame.height));
  const scale = Math.min(width / Math.max(1, maxX - minX), height / Math.max(1, maxY - minY));

  return {
    scale,
    left: width / 2 - ((minX + maxX) / 2) * scale,
    top: height / 2 - ((minY + maxY) / 2) * scale,
  };
}

/**
 * Paints one frame of a sequence on an element.
 *
 * The sheet stays at its natural pixel size and the element is scaled with a
 * single transform, so the browser never resamples frames on different
 * subpixel boundaries.
 *
 * @param element Element that receives the background.
 * @param sequence Sequence being drawn.
 * @param frameIndex Frame to draw.
 * @param scale Scale previously returned by {@link fitSprite}.
 * @returns Nothing.
 */
export function paintSprite(
  element: HTMLElement,
  sequence: SpriteSequence,
  frameIndex: number,
  scale: number,
): void {
  const frame = sequence.frames[frameIndex % sequence.frames.length];

  if (frame === undefined) return;

  element.style.width = `${frame.width}px`;
  element.style.height = `${frame.height}px`;
  element.style.backgroundPosition = `${-frame.left}px ${-frame.top}px`;
  element.style.transform = `scale(${scale}) translate(${frame.offsetX}px, ${frame.offsetY}px)`;
}

/** A running sprite animation. */
export interface AnimatedSprite {
  /** Element to append to the DOM. */
  readonly element: HTMLSpanElement;
  /**
   * Starts playing a sequence.
   *
   * @param url Blob URL of the sheet.
   * @param sequence Sequence to play.
   */
  set(url: string | undefined, sequence: SpriteSequence | undefined): void;
  /** Stops the animation loop. */
  destroy(): void;
}

/**
 * Builds an animated sprite element using the same per-frame painting as the
 * main menu.
 *
 * @param options Box size and optional class for the frame.
 * @returns The animated sprite handle.
 */
export function createAnimatedSprite(options: {
  width: number;
  height: number;
  className?: string;
}): AnimatedSprite {
  const element = document.createElement('span');
  const sheet = document.createElement('span');
  let current: { sequence: SpriteSequence; scale: number } | undefined;
  let raf: number | undefined;

  element.className = options.className ?? 'sprite';
  element.style.position = 'relative';
  element.style.display = 'inline-flex';
  element.style.alignItems = 'center';
  element.style.justifyContent = 'center';
  element.style.overflow = 'hidden';
  element.style.width = `${options.width}px`;
  element.style.height = `${options.height}px`;
  sheet.style.position = 'absolute';
  sheet.style.left = '0';
  sheet.style.top = '0';
  sheet.style.backgroundRepeat = 'no-repeat';
  sheet.style.imageRendering = 'pixelated';
  sheet.style.transformOrigin = '0 0';
  element.append(sheet);

  const tick = (time: number): void => {
    if (current === undefined) return;

    const { sequence, scale } = current;
    const index = Math.floor((time / 1000) * sequence.fps) % sequence.frames.length;

    paintSprite(sheet, sequence, index, scale);
    raf = window.requestAnimationFrame(tick);
  };

  return {
    element,
    set(url, sequence) {
      if (raf !== undefined) {
        window.cancelAnimationFrame(raf);
        raf = undefined;
      }

      current = undefined;
      sheet.style.backgroundImage = url === undefined ? '' : `url("${url}")`;

      if (url === undefined || sequence === undefined || sequence.frames.length === 0) return;

      const { scale, left, top } = fitSprite(sequence, options.width, options.height);

      sheet.style.left = `${left}px`;
      sheet.style.top = `${top}px`;
      current = { sequence, scale };
      paintSprite(sheet, sequence, 0, scale);
      raf = window.requestAnimationFrame(tick);
    },
    destroy() {
      if (raf !== undefined) window.cancelAnimationFrame(raf);
      raf = undefined;
      current = undefined;
    },
  };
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

    return cacheMediaBytes(`sprite:${key}`, bytes, 'image/png', { key });
  } catch {
    return undefined;
  }
}

/**
 * Releases one reference to a sprite object URL.
 *
 * Pair it with every {@link spriteUrlByKey} call whose lifetime is bounded
 * (one-shot effects, splash, loading screen). Sprites that live for the whole
 * session can stay cached.
 *
 * @param key Exact manifest key previously passed to {@link spriteUrlByKey}.
 * @returns Nothing.
 */
export function releaseSpriteUrl(key: string): void {
  releaseMedia(`sprite:${key}`);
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
