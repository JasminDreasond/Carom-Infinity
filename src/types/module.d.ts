/// <reference path="./reflexive.d.ts" />

/**
 * A parsed `.modinfo` / `.modDB` module descriptor.
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
interface ModuleInfo extends ReflexiveObject {
  /** Name shown by the launcher. */
  'Module Display Name'?: string;
  /** Human readable version (`1.0.0.1`). */
  'Display Version Number'?: string;
  /** Monotonic build number. */
  'Build Number'?: number;
  /** Date of the last update, as written by the build tool. */
  'Last Updated Date'?: string;
  /** Every version the launcher can download. */
  'Version Info'?: ReflexiveObject;
}
