/**
 * A parsed background.
 */
interface Background {
  key: string;
  backgroundImage: string;
  midgroundImage: string;
  foregroundImage: string;
  music: string;
  ambient: string;
  shadowOffset: string;
  spriteGenerators: Record<string, any>;
  exampleBrick: string;
}

/**
 * A `.Background` definition.
 */
interface RawBackground {
  'Music Tracks'?: { 'Full Mix Song'?: string; 'Ambient Song'?: string };
  'Background Image'?: string;
  'Midground Image'?: string;
  'Foreground Image'?: string;
  'Shadow Offset'?: string;
  'Sprite Generators'?: ReflexiveObject;
  'Example Brick Sequence'?: string;
}
