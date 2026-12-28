/// <reference path="./reflexive.d.ts" />

/**
 * One frame rectangle from `CSequenceFrameInfoList.Frame Infos`.
 *
 * The game stores the frame list as a single object when there is one frame,
 * an array when there are several, and `""` for an empty sequence. Some
 * sequences also carry leading `""` placeholders inside the array, which the
 * `Frame Info` union below preserves.
 */
interface SpriteFrameInfo {
  /** Class of the frame rectangle. */
  __class__: 'CFrameInfo' | string;
  /** Left edge in the sheet, in pixels. */
  Left: number;
  /** Top edge in the sheet, in pixels. */
  Top: number;
  /** Right edge in the sheet, in pixels. */
  Right: number;
  /** Bottom edge in the sheet, in pixels. */
  Bottom: number;
  /** Horizontal offset from the hot spot to the left edge. */
  UpperLeftXOffset: number;
  /** Vertical offset from the hot spot to the top edge. */
  UpperLeftYOffset: number;
}

/**
 * `CSequence.Dynamic Properties.Sequence of Coordinates`.
 *
 * Only a few effects (currently the Brick Layer arms) carry a coordinate path.
 */
interface SpriteSequenceOfCoordinates {
  /** Class of the coordinate path. */
  __class__: 'CSequenceOfCoordinates' | string;
  /** Serialized list of `[x, y]` points. */
  Coordinates: {
    /** Serializer list marker. */
    __class__: 'Array' | string;
    /** Number of points, when the game writes it. */
    'Item Count'?: number;
    /** Points of the path, in document order. */
    Coordinate: [number, number][];
  };
}

/**
 * `CSequence.Dynamic Properties` block.
 */
interface SpriteDynamicProperties {
  /** Version marker written by the game. */
  __class__: number;
  /** Optional coordinate path. */
  'Sequence of Coordinates'?: SpriteSequenceOfCoordinates;
}

/**
 * `CSequence` block of a `.Sequence` file.
 */
interface SpriteSequence {
  /** Class of the sequence block. */
  __class__: 'CSequence' | string;
  /** Playback rate in frames per second. */
  'Frames Per Second': number;
  /** Blit type (`Transparent Mask`, `Normal`, ...). */
  'Blit Type': string;
  /** Horizontal offset applied by one-shot effects. */
  'X Offset': number;
  /** Vertical offset applied by one-shot effects. */
  'Y Offset': number;
  /** Frame stride. */
  'Use Every': number;
  /** `1` when the final frame is appended even when the stride skips it. */
  'Always Include Last Frame': number;
  /** `1` when missing frame offsets fall back to the frame centre. */
  'Center Hot Spot': number;
  /** `1` when the sheet is blended with black. */
  'Blended With Black': number;
  /** `1` when colour 0 is cropped. */
  'Crop Clor 0': number;
  /** `1` when the sheet uses 8-bit alpha. */
  'Use 8 Bit Alpha': number;
  /** `1` when the image stream uses run-length encoding. */
  'Run Length Encode': number;
  /** `1` when the image stream uses dithering. */
  'Do Dither': number;
  /** `1` when lossless mode 2 is enabled. */
  'Loss Less 2': number;
  /** JPEG quality used by the image stream. */
  'JPEG Quality 2': number;
  /** Optional dynamic properties. */
  'Dynamic Properties'?: SpriteDynamicProperties;
}

/** Alias for the raw `CSequence` block, for modules that shadow `SpriteSequence`. */
type RawSpriteSequence = SpriteSequence;

/** Alias for one raw frame rectangle, for modules that shadow `SpriteFrameInfo`. */
type RawSpriteFrameInfo = SpriteFrameInfo;

/**
 * `CSequenceFrameInfoList` block of a `.Sequence` file.
 */
interface SpriteFrameInfoList {
  /** Class of the frame list. */
  __class__: 'CSequenceFrameInfoList' | string;
  /** Frame rectangles. */
  'Frame Infos': {
    /** Serializer list marker. */
    __class__: 'Array' | string;
    /** Number of frames, when the game writes it. */
    'Item Count'?: number;
    /**
     * Frame list. A single frame is an object, several frames are an array,
     * and an empty sequence is `""`; some arrays contain leading `""`
     * placeholders that the reader filters out.
     */
    'Frame Info': SpriteFrameInfo | '' | Array<SpriteFrameInfo | ''>;
  };
  /** `1` when the frame stream was RLE-encoded. */
  WasRLE: number;
  /** Frame flags stored by the engine. */
  Flags: number;
  /** Blit type stored by the frame list. */
  BlitType: number;
  /** Frames per second stored by the frame list. */
  FPS: number;
}

/**
 * Metadata preserved from a `.Sequence` file.
 */
interface SpriteMetadata {
  /** `CSequence` block. */
  CSequence: SpriteSequence;
  /** `CSequenceFrameInfoList` block. */
  CSequenceFrameInfoList: SpriteFrameInfoList;
}

/**
 * Fields shared by every sprite entry.
 */
interface SpriteEntryBase {
  /** Path relative to `Cache/`, without the extension. */
  key: string;
  /** Public URL of the decoded PNG, or `null` when it could not be decoded. */
  url: string | null;
  /** Width of the decoded PNG, in pixels (`0` when there is no image). */
  sheetW: number;
  /** Height of the decoded PNG, in pixels (`0` when there is no image). */
  sheetH: number;
}

/**
 * A `.Frame` file: a single image and its 8-byte hot spot.
 */
interface SpriteFrameEntry extends SpriteEntryBase {
  /** Which of the two source formats produced this entry. */
  type: 'frame';
  /** Hotspot of the `.Frame` file, as `[x, y]`. */
  hotspot: [number, number];
  /** `.Frame` files have no sequence metadata. */
  metadata?: undefined;
}

/**
 * A `.Sequence` file: an animation sheet plus its `CSequence` metadata.
 */
interface SpriteSequenceEntry extends SpriteEntryBase {
  /** Which of the two source formats produced this entry. */
  type: 'sequence';
  /** `CSequence` / `CSequenceFrameInfoList` metadata. */
  metadata: SpriteMetadata;
  /** `.Sequence` files store offsets per frame, not as a single hot spot. */
  hotspot?: undefined;
}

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
type SpriteEntry = SpriteFrameEntry | SpriteSequenceEntry;
