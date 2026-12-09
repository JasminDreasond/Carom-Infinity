/// <reference path="./reflexive.d.ts" />

/**
 * A single file recorded by a `vssver2.scc` source-control index.
 *
 * Despite the extension these are **not** Visual SourceSafe databases: they are
 * a tiny little-endian index the original build process dropped next to every
 * asset folder. Each entry is 16 bytes on disk.
 */
interface SccEntry {
  /** Numeric identifier assigned by the build tool. */
  id: number;
  /** First 32-bit hash of the original file. */
  hash1: number;
  /** Second 32-bit hash of the original file. */
  hash2: number;
  /** Per-file flags (`2`, `3` and `4` in the retail data). */
  flags: number;
  /** File name, without any directory component. */
  name: string;
}

/**
 * A decoded `vssver2.scc` file, as written to `dump/data/scc/<path>.scc.json`.
 *
 * The manifest is keyed by the path of the `.scc` file relative to the assets
 * folder, so the entry repeats it under `path`.
 */
interface SccManifestEntry {
  /** Path of the `.scc` file, relative to the assets folder. */
  path: string;
  /** Format version (always `1` in the retail data). */
  version: number;
  /** File signature, as a `0x`-prefixed hex string. */
  signature: string;
  /** 12-byte GUID, as a lower-case hex string. */
  guid: string;
  /** Source-control root the folder was built from. */
  root: string;
  /** One entry per file, in file order. */
  entries: SccEntry[];
}
