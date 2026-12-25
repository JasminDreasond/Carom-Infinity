/**
 * One-shot effects of the main menu.
 *
 * Selecting a ship or a ball plays a short sound and a sprite burst over the
 * preview; unlocking one plays the bigger unlock sequence. Both come from the
 * dump, so the animation and its sound stay in step with the game data.
 *
 * @module web/ui/effect
 */

import type { Game } from '#api/Game.js';

import { playSound } from '#web/audio/sfx.js';
import { logLoad } from '#web/utils/log.js';
import { findSpriteKey, releaseSpriteUrl, spriteUrlByKey } from '#web/utils/sprites.js';

/** What the player picked. */
export type EffectKind = 'ship' | 'ball';

/** Which effect to play. */
export type EffectMode = 'select' | 'unlock';

/** One frame of a sprite sheet. */
interface EffectFrame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Horizontal offset from the effect anchor to the frame's left edge. */
  readonly offsetX: number;
  /** Vertical offset from the effect anchor to the frame's top edge. */
  readonly offsetY: number;
}

/** A horizontal sprite sheet and the timing of its frames. */
interface EffectSequence {
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly frames: readonly EffectFrame[];
}

/** Sound and sprite of every effect, keyed by what triggers it. */
const SOUNDS: Record<EffectKind, Record<EffectMode, string>> = {
  ship: {
    select: 'Sounds/UI/Select New Ship',
    unlock: 'Sounds/Ship_Ball Unlocked',
  },
  ball: {
    select: 'Sounds/UI/Select New Ball',
    unlock: 'Sounds/Ship_Ball Unlocked',
  },
};

const SPRITES: Record<EffectKind, Record<EffectMode, string>> = {
  ship: {
    select: 'Effects/RespawnShipFromMultiplayerBombHit',
    unlock: 'Effects/Ship Unlock',
  },
  ball: {
    select: 'Effects/Ball Unlock',
    unlock: 'Effects/Ball Unlock',
  },
};

/**
 * Reads the frames of a sprite sequence from the dump.
 *
 * @param game Game whose sprite manifest is searched.
 * @param key Exact manifest key of the sequence.
 * @returns The sequence, or `undefined` when the dump has no metadata for it.
 */
async function readSequence(game: Game, key: string): Promise<EffectSequence | undefined> {
  const document = await game.document('sprites', key).catch(() => undefined);
  const metadata = document?.metadata ?? document?.data?.metadata;
  const fps = Math.max(1, Number(metadata?.CSequence?.['Frames Per Second'] ?? 30));
  const raw = metadata?.CSequenceFrameInfoList?.['Frame Infos']?.['Frame Info'];
  const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
    (frame) => frame !== null && typeof frame === 'object',
  );

  if (list.length === 0) return undefined;

  const frames = list.map((frame) => {
    const width = Math.max(1, Number(frame.Right ?? 0) - Number(frame.Left ?? 0));
    const height = Math.max(1, Number(frame.Bottom ?? 0) - Number(frame.Top ?? 0));

    return {
      left: Number(frame.Left ?? 0),
      top: Number(frame.Top ?? 0),
      width,
      height,
      offsetX: Number(frame.UpperLeftXOffset ?? -width / 2),
      offsetY: Number(frame.UpperLeftYOffset ?? -height / 2),
    };
  });
  const width = Math.max(...list.map((frame) => Number(frame.Right ?? 0)));
  const height = Math.max(...list.map((frame) => Number(frame.Bottom ?? 0)));

  return { fps, width, height, frames };
}

/** Cancels the effect that is currently playing, if any. */
let cancelActiveEffect: (() => void) | undefined;

/**
 * Plays a sprite sequence once, centred on the anchor or on the viewport.
 *
 * @param url `blob:` URL of the sprite sheet.
 * @param sequence Frames to draw.
 * @param anchor Element to centre on; omitted centres on the viewport.
 * @returns Resolves when the last frame has been drawn.
 */
function playFrames(
  url: string,
  sequence: EffectSequence,
  anchor: DOMRect | null | undefined,
  release: () => void,
): Promise<void> {
  return new Promise((resolve) => {
    cancelActiveEffect?.();

    const layer = document.createElement('div');
    const sprite = document.createElement('div');
    const scale = Math.max(0.5, Math.min(window.innerWidth / 800, window.innerHeight / 600));
    let frame = -1;
    let raf: number | undefined;
    let started = 0;
    let done = false;

    layer.className = 'effect';
    sprite.className = 'effect__sprite';
    layer.append(sprite);
    document.body.append(layer);

    const anchorX =
      anchor === undefined || anchor === null
        ? window.innerWidth / 2
        : anchor.left + anchor.width / 2;
    const anchorY =
      anchor === undefined || anchor === null
        ? window.innerHeight / 2
        : anchor.top + anchor.height / 2;

    const finish = (): void => {
      if (done) return;

      done = true;
      if (raf !== undefined) window.cancelAnimationFrame(raf);
      if (cancelActiveEffect === cancel) cancelActiveEffect = undefined;
      layer.remove();
      release();
      resolve();
    };

    const cancel = (): void => finish();
    cancelActiveEffect = cancel;

    const draw = (now: number): void => {
      if (done) return;

      if (started === 0) started = now;

      // Drive the animation from the frame clock instead of a chained
      // setTimeout: the timer drifts against the display refresh and makes the
      // effect shimmer on 60/120 Hz screens.
      const next = Math.floor(((now - started) / 1000) * sequence.fps);

      if (next >= sequence.frames.length) {
        finish();
        return;
      }

      if (next !== frame) {
        frame = next;

        const current = sequence.frames[frame];

        if (current === undefined) {
          finish();
          return;
        }

        // Each frame stores where its top-left goes relative to the effect's
        // hotspot. Centering the rectangle instead makes the sprite jump when
        // the artwork is not centered inside its frame. Keep the element at
        // 0,0 and move it with a transform so the browser never rounds the
        // frame position differently from its background crop.
        sprite.style.width = `${current.width * scale}px`;
        sprite.style.height = `${current.height * scale}px`;
        sprite.style.backgroundImage = `url("${url}")`;
        sprite.style.backgroundSize = `${sequence.width * scale}px ${sequence.height * scale}px`;
        sprite.style.backgroundPosition = `${-current.left * scale}px ${-current.top * scale}px`;
        sprite.style.transform = `translate3d(${anchorX + current.offsetX * scale}px, ${
          anchorY + current.offsetY * scale
        }px, 0)`;
      }

      raf = window.requestAnimationFrame(draw);
    };

    raf = window.requestAnimationFrame(draw);
  });
}

/**
 * Plays the effect and its sound.
 *
 * @param game Game whose dump holds the assets.
 * @param kind Whether a ship or a ball changed.
 * @param mode Whether the player selected or unlocked the option.
 * @param anchor Element to centre the effect on.
 * @returns Resolves once the effect and the sound have been requested.
 */
export async function playEffect(
  game: Game,
  kind: EffectKind,
  mode: EffectMode = 'select',
  anchor?: Element | null,
): Promise<void> {
  const sound = playSound(game, SOUNDS[kind][mode]).catch((error: unknown) => {
    logLoad(`effect: could not play the ${kind} ${mode} sound`, error);
  });
  const animation = (async () => {
    const key = SPRITES[kind][mode];
    const resolved = await findSpriteKey(game, key);

    if (resolved === undefined) {
      logLoad(`effect: ${key} is not in the dump`);
      return;
    }

    const [url, sequence] = await Promise.all([
      spriteUrlByKey(game, resolved),
      readSequence(game, resolved),
    ]);

    if (url === undefined || sequence === undefined) {
      logLoad(`effect: ${key} has no frames`);
      return;
    }

    await playFrames(url, sequence, anchor?.getBoundingClientRect() ?? null, () =>
      releaseSpriteUrl(resolved),
    );
  })().catch((error: unknown) => {
    logLoad(`effect: could not play ${SPRITES[kind][mode]}`, error);
  });

  await Promise.all([sound, animation]);
}

/**
 * Plays only the selection sound of a ship or a ball, without the sprite
 * effect. The selectable menu uses it while it is open so the menu does not
 * draw the effect underneath the dialog.
 *
 * @param game Game whose dump holds the audio.
 * @param kind Whether a ship or a ball was selected.
 * @returns Resolves once the sound has been requested.
 */
export async function playSelectSound(game: Game, kind: EffectKind): Promise<void> {
  try {
    await playSound(game, SOUNDS[kind].select);
  } catch (error) {
    logLoad(`effect: could not play the ${kind} select sound`, error);
  }
}

/**
 * Plays the effect of selecting a ship or a ball.
 *
 * @param game Game whose dump holds the assets.
 * @param kind Whether a ship or a ball was selected.
 * @param anchor Element to centre the effect on.
 * @returns Resolves once the effect has been requested.
 */
export function playSelectEffect(
  game: Game,
  kind: EffectKind,
  anchor?: Element | null,
): Promise<void> {
  return playEffect(game, kind, 'select', anchor);
}

/**
 * Plays the effect of unlocking a ship or a ball.
 *
 * @param game Game whose dump holds the assets.
 * @param kind Whether a ship or a ball was unlocked.
 * @param anchor Element to centre the effect on.
 * @returns Resolves once the effect has been requested.
 */
export function playUnlockEffect(
  game: Game,
  kind: EffectKind,
  anchor?: Element | null,
): Promise<void> {
  return playEffect(game, kind, 'unlock', anchor);
}
