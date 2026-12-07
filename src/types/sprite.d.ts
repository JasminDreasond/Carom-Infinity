/// <reference path="./reflexive.d.ts" />

/**
 * A parsed sprite manifest entry.
 *
 * A `.Sequence` keeps its decoded metadata tree verbatim under `metadata` (the
 * same shape as every other Reflexive document), while a `.Frame` only carries
 * its 8-byte hotspot. In both cases `url`, `sheetW` and `sheetH` describe the
 * PNG that was decoded next to the JSON.
 */
interface SpriteEntry {
  type: 'frame' | 'sequence';
  /** Path relative to `Cache/`, without the extension. */
  key: string;
  /** Public URL of the decoded PNG, or `null` when it could not be decoded. */
  url?: string | null;
  /** Width of the decoded PNG, in pixels. */
  sheetW?: number;
  /** Height of the decoded PNG, in pixels. */
  sheetH?: number;
  /** Raw `CSequence` / `CSequenceFrameInfoList` tree (`.Sequence` only). */
  metadata?: ReflexiveObject;
  /** Hotspot of a `.Frame` file, as `[x, y]`. */
  hotspot?: [number, number];
}
