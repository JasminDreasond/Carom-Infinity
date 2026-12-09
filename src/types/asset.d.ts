/// <reference path="./reflexive.d.ts" />

/**
 * A public asset URL, relative to `dump/`.
 *
 * The `audio`, `fonts` and `movies` builders do not reshape the data they find:
 * they copy (or transcode) the file into `dump/assets/` and store the URL the
 * game should load. The value is always POSIX style and always starts with
 * `assets/`, so a consumer can resolve it against the dump root.
 *
 * @example "assets/sounds/Recall.ogg"
 */
type AssetUrl = string;

/**
 * The manifest produced by the `audio` builder.
 *
 * Keys are the logical audio names (`Music/<path>` or `Sounds/<path>`, without
 * the extension) and the values are the public URL of the copied file.
 */
interface AudioManifest {
  [key: string]: AssetUrl;
}

/**
 * The manifest produced by the `movies` builder.
 *
 * Keys are the path of the `.swf` file relative to `Movies/`, without the
 * extension; the value is the URL of the transcoded `.mp4`.
 */
interface MovieManifest {
  [key: string]: AssetUrl;
}

/**
 * The manifest produced by the `fonts` builder.
 *
 * It mixes two kinds of entries under a single folder:
 *
 * - `CFont` documents (`.font.txt`), kept as the `ReflexiveDocument` wrapper
 *   that every `documents.js` builder emits;
 * - the copied TTF files, stored as the public URL of the font.
 */
interface FontManifest {
  [key: string]: ReflexiveDocument | AssetUrl;
}
