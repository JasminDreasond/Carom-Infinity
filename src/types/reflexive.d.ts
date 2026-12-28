/**
 * A leaf value produced by the Reflexive object parser.
 *
 * Every value in the source format is text. The builders keep that text as-is
 * and only convert the values that are unambiguously typed:
 *
 * - `12`, `-1.5`, `1e3` become `number`;
 * - `1, 2, 3` becomes `number[]`;
 * - everything else stays a `string`.
 *
 * Booleans never appear: the game stores them as `0` / `1`, which the parser
 * keeps as numbers.
 */
type ReflexiveScalar = string | number | number[];

/**
 * A value produced by the Reflexive object parser.
 */
type ReflexiveValue = ReflexiveScalar | ReflexiveObject | ReflexiveValue[];

/**
 * An opaque binary payload embedded in a document.
 *
 * A few fields (the `Compressed Thumbnail` of a level, for example) store a
 * `Key=<n> bytes of binary in ASCII esc` header followed by a braced block that
 * must survive a round-trip byte for byte. The parser keeps the raw lines so the
 * document can be written back untouched.
 */
interface ReflexiveBinaryBlock {
  /** Header value, e.g. `1234 bytes of binary in ASCII esc`. */
  __class__: string;
  /** Raw lines between the braces, indentation included. */
  __binary__: string[];
}

/**
 * A parsed Reflexive object: an ordered map of keys to values.
 *
 * The key order matches the order of the source file and the class name is
 * stored under `__class__`.
 */
interface ReflexiveObject {
  [key: string]: ReflexiveValue | undefined;
}

/**
 * A list, as written by the Reflexive object serializer.
 *
 * Lists are plain objects with a discriminator and one property that holds the
 * items, so they are **not** JSON arrays:
 *
 * ```text
 * Bricks
 * {
 *     __class__=Array
 *     Item Count=2
 *     Brick
 *     {
 *         ...
 *     }
 *     Brick
 *     {
 *         ...
 *     }
 * }
 * ```
 *
 * Two rules are worth memorising, because every level file depends on them:
 *
 * 1. `Item Count` is only written when the list holds **two or more** items. A
 *    one-item list is inlined as a bare object and has no count at all, which
 *    is why every list is typed `T | T[]` below.
 * 2. The key that holds the items (`Brick`, `Round`, `Step`, ...) is **not**
 *    the same as the key of the list itself (`Bricks`, `Round List`,
 *    `Steps`, ...). It is the singular of the property name and is therefore
 *    passed as the second type argument.
 *
 * @template T Type of one item.
 * @template K Name of the property that holds the items.
 */
type ReflexiveList<T, K extends string> = {
  /** Always `"Array"`; omitted on a few hand-edited files. */
  __class__?: 'Array';
  /**
   * Number of items, **only** present when the list has two or more of them.
   *
   * A missing count therefore means "exactly one item", never "empty".
   */
  'Item Count'?: number;
} & {
  [P in K]?: T | T[];
};

/**
 * A generic Reflexive document, as emitted by the catch-all document builders
 * (`.foo`, `.PGen`, `.JWindowSkin`, `.Achievement`, `.Animation`, ...).
 *
 * This is the value written to `dump/data/<builder>/<path>.<ext>.json` for every
 * entry of a `documents.js` builder: the parsed tree is wrapped with the path it
 * came from so a consumer can resolve the original file without the file name.
 *
 * The generic parameter narrows {@link data}; `ReflexiveDocument` without one
 * keeps the old `ReflexiveObject` default for generic manifests.
 */
interface ReflexiveDocument<T extends ReflexiveObject = ReflexiveObject> {
  /** Path relative to `Resources/`, without the file extension. */
  key: string;
  /** Root class name (`__class__`) declared by the document. */
  class: string;
  /** Path relative to `Resources/`, including the file extension. */
  path: string;
  /** Fully parsed document tree. */
  data: T;
}
