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
