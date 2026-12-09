/// <reference path="./reflexive.d.ts" />

/**
 * A `.Frame` or `.Sequence` decoded into `dump/data/sprites/`.
 *
 * The two source formats share the same envelope but not the same payload:
 *
 * - a `.Frame` is a single image with an 8-byte hotspot and no metadata;
 * - a `.Sequence` is an animation: its `CSequence` / `CSequenceFrameInfoList`
 *   tree is kept verbatim under `metadata` and the first frame is decoded.
 *
 * In both cases `url`, `sheetW` and `sheetH` describe the PNG that was written
 * next to the JSON. They are `null` / `0` when the image stream could not be
 * decoded, which is why they are not optional.
 */
interface SpriteEntry {
  /** Which of the two source formats produced this entry. */
  type: 'frame' | 'sequence';
  /** Path relative to `Cache/`, without the extension. */
  key: string;
  /** Public URL of the decoded PNG, or `null` when it could not be decoded. */
  url: string | null;
  /** Width of the decoded PNG, in pixels (`0` when there is no image). */
  sheetW: number;
  /** Height of the decoded PNG, in pixels (`0` when there is no image). */
  sheetH: number;
  /**
   * Raw `CSequence` / `CSequenceFrameInfoList` tree (`.Sequence` only).
   *
   * The document has two roots, so it is a map of class name to block rather
   * than a single object with a `__class__`.
   */
  metadata?: Record<string, ReflexiveObject>;
  /** Hotspot of a `.Frame` file, as `[x, y]` (`.Frame` only). */
  hotspot?: [number, number];
}
