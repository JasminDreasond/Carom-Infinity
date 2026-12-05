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
