/** A `.BrickStyleSheet` definition. */
export interface RawBrickStyle {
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
