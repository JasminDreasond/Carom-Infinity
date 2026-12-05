/**
 * A value produced by the Reflexive object parser.
 */
type ReflexiveValue = string | ReflexiveObject | ReflexiveObject[];

/**
 * A parsed Reflexive object: an ordered map of keys to values.
 */
interface ReflexiveObject {
  [key: string]: ReflexiveValue;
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
  data: Record<string, any>;
}
