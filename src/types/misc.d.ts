/// <reference path="./reflexive.d.ts" />

/**
 * A single line of the `Credits.txt` script.
 */
interface CreditLine {
  type: 'frame' | 'text';
  value: string;
}

/**
 * The manifest produced by the `misc` builder.
 */
interface MiscManifest {
  credits?: CreditLine[];
  affiliate?: Record<string, any>;
}
