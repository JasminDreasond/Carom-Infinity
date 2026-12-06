/// <reference path="./reflexive.d.ts" />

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
