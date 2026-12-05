/// <reference types="node" />

/** A value produced by the Reflexive object parser. */
export type ReflexiveValue = string | ReflexiveObject | ReflexiveObject[];

/** A parsed Reflexive object: an ordered map of keys to values. */
export interface ReflexiveObject {
  [key: string]: ReflexiveValue;
}
