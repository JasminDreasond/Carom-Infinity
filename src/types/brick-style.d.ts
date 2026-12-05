/**
 * A 2D point (`[x, y]`) used by brick polygons.
 */
type Point = [number, number];

/**
 * A parsed brick style.
 */
interface BrickStyle {
  key: string;
  class: string;
  name: string;
  score: number;
  sequence: string;
  switchingSequence: string;
  hitImages: string[];
  destroyedSeq: string;
  destroyedSound: string;
  damagedSound: string;
  indestructibleSound: string;
  pickupSound: string;
  pickupSeq: string;
  explosionX: number;
  explosionY: number;
  explosionDelay: number;
  collisionPoly: Point[];
  gridPoly: Point[];
  defaultTint: string;
  raw: Record<string, any>;
}

/**
 * A `.BrickStyleSheet` definition.
 */
interface RawBrickStyle {
  __class__?: string;
  Name?: string;
  Score?: string;
  'Primary Sequence'?: string;
  'Idle Sequence'?: string;
  'Editor Sequence'?: string;
  'Editor Button Sequence'?: string;
  'Switching Sequence'?: string;
  'Hit Image'?: { 'Hit Image'?: string | string[] };
  'Destroyed Seq'?: string;
  'Destroyed Sequence'?: string;
  'Destroyed Sound'?: string;
  'Damaged Sound'?: string;
  'Indestructible Sound'?: string;
  'Pickup Sound'?: string;
  'Pickup Seq'?: string;
  'Explosion X Radius'?: string;
  'Explosion Y Radius'?: string;
  'Explosion Delay'?: string;
  'Collision Poly'?: string;
  'Grid Polygon'?: string;
  'Default Tint'?: string;
}
