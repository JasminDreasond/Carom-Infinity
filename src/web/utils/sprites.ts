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

import { logLoad } from '#web/utils/log.js';
import { loadMediaBytes, releaseMedia } from '#web/utils/media-cache.js';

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
    const document = await game.document<SpriteEntry>('sprites', key);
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

/** One point of a `CSequence` coordinate path. */
export interface SpriteCoordinate {
  /** X coordinate in the sequence's frame space. */
  readonly x: number;
  /** Y coordinate in the sequence's frame space. */
  readonly y: number;
}

/**
 * Source codec settings stored on `CSequence`.
 *
 * The builder already applied these when it decoded the frame stream to PNG;
 * they are exposed so reading a dump does not lose the original document.
 */
export interface SpriteCodec {
  /** `CSequence.Blit Type`. */
  readonly blitType: string;
  /** `CSequence.Blended With Black`. */
  readonly blendedWithBlack: boolean;
  /** `CSequence.Crop Clor 0`. */
  readonly cropColor0: boolean;
  /** `CSequence.Use 8 Bit Alpha`. */
  readonly use8BitAlpha: boolean;
  /** `CSequence.Run Length Encode`. */
  readonly runLengthEncode: boolean;
  /** `CSequence.Do Dither`. */
  readonly doDither: boolean;
  /** `CSequence.Loss Less 2`. */
  readonly lossLess2: boolean;
  /** `CSequence.JPEG Quality 2`. */
  readonly jpegQuality: number;
}

/** A sprite sequence with its timing and frames. */
export interface SpriteSequence {
  /** Frames per second (`CSequence.Frames Per Second`, falling back to `CSequenceFrameInfoList.FPS`). */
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
  /** `CSequenceFrameInfoList.FPS`. */
  readonly frameListFps: number;
  /** `CSequenceFrameInfoList.WasRLE`. */
  readonly wasRLE: boolean;
  /** `CSequenceFrameInfoList.Flags`. */
  readonly flags: number;
  /** `CSequenceFrameInfoList.BlitType`. */
  readonly blitType: number;
  /** `CSequenceFrameInfoList.Frame Infos.Item Count` (declared frame count). */
  readonly declaredFrameCount: number;
  /** Source codec settings from `CSequence`. */
  readonly codec: SpriteCodec;
  /** `CSequence.Dynamic Properties.Sequence of Coordinates`, when present. */
  readonly coordinates: readonly SpriteCoordinate[];
  /** Frames in draw order, after applying `Use Every` and `Always Include Last Frame`. */
  readonly frames: readonly SpriteFrame[];
}

/**
 * Reads the `Sequence of Coordinates` path some sequences carry in
 * `CSequence.Dynamic Properties`.
 *
 * @param sequence Raw `CSequence` block.
 * @returns The coordinates, in document order.
 */
function readCoordinates(sequence: Partial<RawSpriteSequence>): SpriteCoordinate[] {
  const raw = sequence['Dynamic Properties']?.['Sequence of Coordinates']?.Coordinates
    ?.Coordinate as unknown;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const coordinates: SpriteCoordinate[] = [];

  for (const point of list) {
    if (!Array.isArray(point) || point.length < 2) continue;

    const x = Number(point[0]);
    const y = Number(point[1]);

    if (Number.isFinite(x) && Number.isFinite(y)) coordinates.push({ x, y });
  }

  return coordinates;
}

/**
 * Reads the frames and timing of a sprite sequence.
 *
 * Every relevant field of the official `CSequence` and
 * `CSequenceFrameInfoList` documents is honoured, plus the native
 * `sheetW`/`sheetH` dimensions of the decoded sheet.
 *
 * @param game Game whose dump holds the sequence.
 * @param key Exact manifest key.
 * @returns The sequence, or `undefined` when the dump has no metadata for it.
 */
export async function spriteSequence(game: Game, key: string): Promise<SpriteSequence | undefined> {
  try {
    const document = await game.document<SpriteEntry & { data?: { metadata?: SpriteMetadata } }>(
      'sprites',
      key,
    );
    const metadata = document?.metadata ?? document?.data?.metadata;
    const sequence = (metadata?.CSequence ?? {}) as Partial<RawSpriteSequence>;
    const frameInfoList = metadata?.CSequenceFrameInfoList;
    const frameListFps = Number(frameInfoList?.FPS ?? 0);
    const rawFps = [sequence['Frames Per Second'], frameListFps]
      .map(Number)
      .find((value) => Number.isFinite(value) && value > 0);
    const useEvery = Math.max(1, Math.floor(Number(sequence['Use Every'] ?? 1)) || 1);
    const fps = (rawFps ?? 30) / useEvery;
    const alwaysIncludeLastFrame = Number(sequence['Always Include Last Frame'] ?? 0) !== 0;
    const centerHotSpot = Number(sequence['Center Hot Spot'] ?? 0) !== 0;
    const offsetX = Number(sequence['X Offset'] ?? 0);
    const offsetY = Number(sequence['Y Offset'] ?? 0);
    const raw = frameInfoList?.['Frame Infos']?.['Frame Info'];
    const rawFrames = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    const declaredFrameCount = Number(
      frameInfoList?.['Frame Infos']?.['Item Count'] ?? rawFrames.length,
    );

    if (Number.isFinite(declaredFrameCount) && declaredFrameCount !== rawFrames.length) {
      const message = `sprites: ${key} declares ${declaredFrameCount} frame(s) but has ${rawFrames.length}`;

      logLoad(message);
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('carom:sprite-warning', {
            detail: { key, declared: declaredFrameCount, actual: rawFrames.length, message },
          }),
        );
      }
    }

    const list = rawFrames.filter(
      (frame): frame is RawSpriteFrameInfo => frame !== null && typeof frame === 'object',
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
      frameListFps,
      wasRLE: Number(frameInfoList?.WasRLE ?? 0) !== 0,
      flags: Number(frameInfoList?.Flags ?? 0),
      blitType: Number(frameInfoList?.BlitType ?? 0),
      declaredFrameCount: Number.isFinite(declaredFrameCount)
        ? declaredFrameCount
        : rawFrames.length,
      codec: {
        blitType: String(sequence['Blit Type'] ?? ''),
        blendedWithBlack: Number(sequence['Blended With Black'] ?? 0) !== 0,
        cropColor0: Number(sequence['Crop Clor 0'] ?? 0) !== 0,
        use8BitAlpha: Number(sequence['Use 8 Bit Alpha'] ?? 0) !== 0,
        runLengthEncode: Number(sequence['Run Length Encode'] ?? 0) !== 0,
        doDither: Number(sequence['Do Dither'] ?? 0) !== 0,
        lossLess2: Number(sequence['Loss Less 2'] ?? 0) !== 0,
        jpegQuality: Number(sequence['JPEG Quality 2'] ?? 0),
      },
      coordinates: readCoordinates(sequence),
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

/** One entry of the shared sprite animation loop. */
interface AnimatedSpriteState {
  readonly sheet: HTMLSpanElement;
  current: { sequence: SpriteSequence; scale: number } | undefined;
}

/** Every sprite currently using the shared animation loop. */
const animatedSprites = new Set<AnimatedSpriteState>();
let animationFrame: number | undefined;

/**
 * Advances every animated sprite with one shared `requestAnimationFrame`.
 *
 * The loop stops as soon as the last sprite calls `destroy()` (or clears its
 * sequence) and is only scheduled again when another sprite needs it.
 *
 * @param time High-resolution timestamp supplied by the browser.
 * @returns Nothing.
 */
function tickAnimatedSprites(time: number): void {
  animationFrame = undefined;

  for (const sprite of animatedSprites) {
    if (sprite.current === undefined) continue;

    const { sequence, scale } = sprite.current;
    const index = Math.floor((time / 1000) * sequence.fps) % sequence.frames.length;

    paintSprite(sprite.sheet, sequence, index, scale);
  }

  if (animatedSprites.size > 0) {
    animationFrame = window.requestAnimationFrame(tickAnimatedSprites);
  }
}

/**
 * Adds a sprite to the shared animation loop, starting it when needed.
 *
 * @param sprite Sprite to animate.
 * @returns Nothing.
 */
function startAnimatedSprite(sprite: AnimatedSpriteState): void {
  animatedSprites.add(sprite);

  if (animationFrame === undefined) {
    animationFrame = window.requestAnimationFrame(tickAnimatedSprites);
  }
}

/**
 * Removes a sprite from the shared animation loop.
 *
 * @param sprite Sprite to stop.
 * @returns Nothing.
 */
function stopAnimatedSprite(sprite: AnimatedSpriteState): void {
  animatedSprites.delete(sprite);

  if (animatedSprites.size === 0 && animationFrame !== undefined) {
    window.cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
  }
}

/**
 * Builds an animated sprite element using the same per-frame painting as the
 * main menu.
 *
 * All sprites share one `requestAnimationFrame` loop; it is cancelled when the
 * last sprite is destroyed.
 *
 * @param options Box size and optional class for the frame.
 * @returns The animated sprite handle.
 */
export function createAnimatedSprite(options: {
  width: number;
  height: number;
  className?: string;
  /** Fill the parent box and repaint when it resizes. */
  responsive?: boolean;
}): AnimatedSprite {
  const element = document.createElement('span');
  const sheet = document.createElement('span');
  const state: AnimatedSpriteState = { sheet, current: undefined };
  let observer: ResizeObserver | undefined;
  let source: { url: string; sequence: SpriteSequence | undefined } | undefined;

  element.className = options.className ?? 'sprite';
  element.style.position = 'relative';
  element.style.display = 'inline-flex';
  element.style.alignItems = 'center';
  element.style.justifyContent = 'center';
  element.style.overflow = 'hidden';
  element.style.width = options.responsive ? '100%' : `${options.width}px`;
  element.style.height = options.responsive ? '100%' : `${options.height}px`;
  sheet.style.position = 'absolute';
  sheet.style.left = '0';
  sheet.style.top = '0';
  sheet.style.backgroundRepeat = 'no-repeat';
  sheet.style.imageRendering = 'pixelated';
  sheet.style.transformOrigin = '0 0';
  element.append(sheet);

  const paint = (): void => {
    if (source?.sequence === undefined || source.sequence.frames.length === 0) return;

    const rect = options.responsive ? element.getBoundingClientRect() : undefined;
    const width = options.responsive ? Math.round(rect?.width ?? 0) : options.width;
    const height = options.responsive ? Math.round(rect?.height ?? 0) : options.height;

    if (width < 1 || height < 1) return;

    const { scale, left, top } = fitSprite(source.sequence, width, height);

    sheet.style.left = `${left}px`;
    sheet.style.top = `${top}px`;
    state.current = { sequence: source.sequence, scale };
    paintSprite(sheet, source.sequence, 0, scale);
    startAnimatedSprite(state);
  };

  if (options.responsive) {
    observer = new ResizeObserver(paint);
    observer.observe(element);
  }

  return {
    element,
    set(url, sequence) {
      stopAnimatedSprite(state);
      state.current = undefined;
      sheet.style.backgroundImage = url === undefined ? '' : `url("${url}")`;
      source =
        url === undefined || sequence === undefined || sequence.frames.length === 0
          ? undefined
          : { url, sequence };
      paint();
    },
    destroy() {
      observer?.disconnect();
      stopAnimatedSprite(state);
      state.current = undefined;
    },
  };
}

/** Options for {@link createAnimatedSpriteElement}. */
export interface AnimatedSpriteElementOptions {
  /** Class applied to the host element. */
  readonly className?: string;
  /** Accessible label; omitted for decorative sprites. */
  readonly alt?: string;
  /** Receives the cleanup callback that stops the animation. */
  readonly cleanups?: Array<() => void>;
}

/**
 * Builds a responsive animated sprite element backed by the shared sprite loop.
 *
 * @param game Game whose dump holds the sprite.
 * @param key Exact sprite manifest key.
 * @param options Element options.
 * @returns The host element, or `undefined` when the sprite is missing.
 */
export async function createAnimatedSpriteElement(
  game: Game,
  key: string,
  options: AnimatedSpriteElementOptions = {},
): Promise<HTMLSpanElement | undefined> {
  const [url, sequence] = await Promise.all([spriteUrl(game, key), spriteSequence(game, key)]);

  if (url === undefined) return undefined;

  const host = document.createElement('span');

  if (options.className !== undefined) host.className = options.className;
  if (options.alt !== undefined) {
    host.setAttribute('role', 'img');
    host.setAttribute('aria-label', options.alt);
  }

  const sprite = createAnimatedSprite({
    width: 0,
    height: 0,
    className: 'sprite__canvas',
    responsive: true,
  });

  sprite.set(url, sequence);
  host.append(sprite.element);
  options.cleanups?.push(() => sprite.destroy());

  return host;
}

/**
 * Builds an image element from a static sprite sequence.
 *
 * @param game Game whose dump holds the sprite.
 * @param key Exact sprite manifest key.
 * @param options Image options.
 * @returns The image element, or `undefined` when the sprite is missing.
 */
export async function createSpriteImage(
  game: Game,
  key: string,
  options: { className?: string; alt?: string } = {},
): Promise<HTMLImageElement | undefined> {
  const url = await spriteUrl(game, key);

  if (url === undefined) return undefined;

  return Object.assign(document.createElement('img'), {
    className: options.className ?? '',
    src: url,
    alt: options.alt ?? '',
    draggable: false,
  });
}

/** The 8-byte hot spot stored by a `.Frame` document. */
export interface SpriteHotspot {
  /** Horizontal offset of the hot spot from the top-left corner. */
  readonly x: number;
  /** Vertical offset of the hot spot from the top-left corner. */
  readonly y: number;
}

/**
 * Reads the hot spot of a `.Frame` sprite, when it has one.
 *
 * `.Sequence` sprites carry their offsets on every frame instead; `undefined`
 * is returned for them and for missing sprites.
 *
 * @param game Game whose dump holds the sprite.
 * @param name Manifest key or path of the sprite.
 * @returns The hot spot, or `undefined` when the sprite has none.
 */
export async function spriteHotspot(game: Game, name: string): Promise<SpriteHotspot | undefined> {
  try {
    const key = (await findSpriteKey(game, name)) ?? name;
    const document = await game.document<SpriteEntry>('sprites', key);
    const hotspot = document?.hotspot;

    if (!Array.isArray(hotspot) || hotspot.length < 2) return undefined;

    const x = Number(hotspot[0]);
    const y = Number(hotspot[1]);

    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;

    return { x, y };
  } catch {
    return undefined;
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
    return await loadMediaBytes(`sprite:${key}`, 'image/png', () => game.sprite(key), { key });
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
