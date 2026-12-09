/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `CStandAloneFrame` texture descriptor (every `.txt` under
 * `Resources` and `Interface` whose root class is `CStandAloneFrame`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface Texture extends ReflexiveObject {
  /** How the transparent colour is picked. */
  'Blit Type'?: string;
  /** `1` when the texture is blended with black. */
  'Blended With Black'?: number;
  /** `1` when the hot spot is the centre of the image. */
  'Center Hot Spot'?: number;
  /** `1` when the texture is converted to 16-bit. */
  'Change Bit Depth'?: number;
  /** `1` when the texture is dithered. */
  'Do Dither'?: number;
  /** JPEG quality used by the lossy codec. */
  'JPEG Quality 2'?: number;
  /** `1` when the texture is run-length encoded. */
  'Run Length Encode'?: number;
  /** Palette overrides, when the texture is palettised. */
  'Dynamic Properties'?: ReflexiveObject;
}
