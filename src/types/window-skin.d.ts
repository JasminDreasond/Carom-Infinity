/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.JWindowSkin` theme (every `.JWindowSkin` file under
 * `Resources/Interface/JWindowSkins`).
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted. The whole theme lives under `Options`, which is why it
 * is the only field with a shape of its own.
 */
interface WindowSkin extends ReflexiveObject {
  /** Every colour, border and offset of the theme. */
  Options?: ReflexiveObject;
}
