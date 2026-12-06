/**
 * A leaf value produced by the Reflexive object parser.
 *
 * Every value in the source format is text. The builders keep that text as-is
 * and only convert the values that are unambiguously typed:
 *
 * - `12`, `-1.5`, `1e3` become `number`;
 * - `1, 2, 3` becomes `number[]`;
 * - everything else stays a `string`.
 */
type ReflexiveScalar = string | number | number[];

/**
 * A value produced by the Reflexive object parser.
 */
type ReflexiveValue = ReflexiveScalar | ReflexiveObject | ReflexiveValue[];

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
 * A generic Reflexive document, as emitted by the catch-all document builders
 * (`.foo`, `.PGen`, `.JWindowSkin`, `.Achievement`, `.Animation`, ...).
 */
interface ReflexiveDocument {
  /** Path relative to `Resources/`, without the file extension. */
  key: string;
  /** Root class name (`__class__`) declared by the document. */
  class: string;
  /** Path relative to `Resources/`, including the file extension. */
  path: string;
  /** Fully parsed document tree. */
  data: ReflexiveObject;
}
