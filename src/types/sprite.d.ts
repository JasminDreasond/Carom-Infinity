/**
 * A single frame inside a `.Sequence` file.
 */
interface RawFrameInfo {
  Left?: string;
  Top?: string;
  Right?: string;
  Bottom?: string;
  UpperLeftXOffset?: string;
  UpperLeftYOffset?: string;
}

/**
 * A `.Sequence` metadata block.
 */
interface RawSequence {
  CSequence?: {
    'Frames Per Second'?: string;
    'Blit Type'?: string;
    'Center Hot Spot'?: string;
    'Blended With Black'?: string;
  };
  CSequenceFrameInfoList?: {
    FPS?: string;
    'Frame Infos'?: { 'Frame Info'?: RawFrameInfo | RawFrameInfo[] };
  };
}

/**
 * A single sprite frame rectangle.
 */
interface SpriteFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
}

/**
 * A parsed sprite manifest entry.
 */
interface SpriteEntry {
  type: 'frame' | 'sequence';
  key: string;
  url?: string | null;
  sheetW?: number;
  sheetH?: number;
  fps?: number;
  blitType?: string;
  centerHotSpot?: number;
  blendedWithBlack?: number;
  hotspot?: [number, number];
  frames?: SpriteFrame[];
}
