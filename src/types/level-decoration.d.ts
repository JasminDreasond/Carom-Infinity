/// <reference path="./reflexive.d.ts" />
/// <reference path="./level-script.d.ts" />

/**
 * The background artwork of a round.
 *
 * A decoration set is a flat list of vector shapes, bitmap decals and groups of
 * both. It is drawn back to front in file order, before the bricks.
 *
 * @module level-decoration
 */

/**
 * The artwork of a round.
 *
 * The set is authored against an 800x600 canvas; `Size` is kept so the editor
 * can rescale the whole set when the board size changes.
 */
interface DecorationSet {
  __class__?: 'CDecorationSet';
  /**
   * Shapes and decals, drawn in order.
   *
   * The editor leaves a placeholder string behind when a decoration is
   * deleted, so the items are not always an object.
   */
  Decorations?: ReflexiveList<Decoration | string, 'Decoration'>;
  /** `[width, height]` the decorations were authored against. */
  Size?: [number, number];
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A vector shape, a bitmap decal or a group of both. */
type Decoration = DecorationShape | DecorationGroup | Decal;

/** A filled and outlined vector path. */
interface DecorationShape {
  __class__?: 'CDecorationShape';
  /** `[x, y]` offset of the shape. */
  Position: [number, number];
  /** Gaussian blur radius, in pixels. */
  'Blur Radius'?: number;
  /** Path in the `[ ] :M x, y :L x, y ...` mini-language of the editor. */
  Shape: string;
  /** Texture tiled inside the shape, or `!None`. */
  'Fill Texture'?: string;
  /** `[r, g, b, a]` fill colour. */
  'Fill Color'?: [number, number, number, number];
  /** `1` to use additive blending for the fill. */
  'Additive Blend Fill'?: number;
  /** `[x, y]` offset of {@link FillTexture}. */
  'Texture Offset'?: [number, number];
  /** `1` to scale the texture with the shape. */
  'Texture Relative to Prop'?: number;
  /** `1` to mirror the texture instead of wrapping it. */
  'Reflect instead of Wrap'?: number;
  /** Texture stroked along the outline, or `!None`. */
  'Outline Texture'?: string;
  /** `[r, g, b, a]` outline colour. */
  'Outline Color'?: [number, number, number, number];
  /** `1` to use additive blending for the outline. */
  'Additive Blend Outline'?: number;
  /** Outline width, in pixels. */
  'Outline Width'?: number;
}

/** A group of decorations transformed as one. */
interface DecorationGroup {
  __class__?: 'CDecorationGroup';
  /** `[x, y]` offset applied to the whole group. */
  Position: [number, number];
  /** Gaussian blur radius, in pixels. */
  'Blur Radius'?: number;
  /** Members of the group. */
  'Decoration Group'?: ReflexiveList<Decoration | string, 'Grouped Decoration'>;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}

/** A bitmap pasted on the background. */
interface Decal {
  __class__?: 'CDecal';
  /** `[x, y]` position. */
  Position: [number, number];
  /** Gaussian blur radius, in pixels. */
  'Blur Radius'?: number;
  /** `[x, y]` offset from {@link Position}. */
  Offset?: [number, number];
  /** `1` to mirror the image horizontally. */
  Mirror?: number;
  /** `1` to draw the image with additive blending. */
  Intensify?: number;
  /** Horizontal scale. */
  'Scale X'?: number;
  /** Vertical scale. */
  'Scale Y'?: number;
  /** Rotation, in degrees. */
  Rotation?: number;
  /** `[r, g, b, a]` tint. */
  Color?: [number, number, number, number];
  /** Image to draw. */
  'Image Source'?: FrameSelector;
  /** Editor scratch space. */
  'Dynamic Properties'?: DynamicProperties;
}
