/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.Background` definition.
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted, so `Shadow Offset` stays a string while `Draw Shadows`
 * becomes a number.
 */
type Background = ReflexiveObject;
