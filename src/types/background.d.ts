import type { ReflexiveObject } from './reflexive.js';

/** A `.Background` definition. */
export interface RawBackground {
  'Music Tracks'?: { 'Full Mix Song'?: string; 'Ambient Song'?: string };
  'Background Image'?: string;
  'Midground Image'?: string;
  'Foreground Image'?: string;
  'Shadow Offset'?: string;
  'Sprite Generators'?: ReflexiveObject;
  'Example Brick Sequence'?: string;
}
