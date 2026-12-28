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
