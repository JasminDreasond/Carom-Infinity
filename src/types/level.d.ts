/// <reference path="./reflexive.d.ts" />

/**
 * A level pack, as written to `data/levels/<path>.<ext>.json`.
 *
 * The raw Reflexive tree is kept verbatim, so every original key, value and
 * their order survive. A `.RicochetI` file wraps its rounds in `Round List`;
 * a bare `.Ricochet` file is a single `CBrickLayout` round.
 */
type LevelPack = ReflexiveObject;

/**
 * A level pack as listed in the `_packs` index (rounds replaced by their names).
 */
interface LevelPackSummary {
  /** Path relative to `Resources/Rounds/`, without the extension. */
  key: string;
  /** URL-safe identifier derived from {@link key}. */
  slug: string;
  /** Extension of the source file (`.RicochetI`, `.Ricochet`, `.RicochetLW`). */
  extension: string;
  /** File name without its extension. */
  name: string;
  /** Pack author, as declared by the file. */
  author: string;
  /** Pack description, as declared by the file. */
  description: string;
  /** Number of rounds in the pack. */
  roundCount: number;
  /** Display name of every round, in file order. */
  roundNames: string[];
}

/**
 * A parsed `.Quest.txt` file.
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
type Quest = ReflexiveObject;

/**
 * The result of building quests and level packs.
 *
 * Every level pack is written to its own file, so the result is a flat map of
 * `path -> LevelPack` plus two bookkeeping entries that the writer turns into
 * their own files:
 *
 * - `_quests` becomes `levels/_quests.json` (one entry per `.Quest.txt`);
 * - `_packs` becomes `levels/_packs.json` (the summaries).
 *
 * The leading underscore keeps both indexes out of the per-pack item count while
 * a single folder still holds everything the level browser needs.
 */
interface QuestAndLevelsResult {
  [path: string]: LevelPack | Record<string, Quest> | LevelPackSummary[];
  /** Every `.Quest.txt` file, keyed by file name. */
  _quests: Record<string, Quest>;
  /** One entry per level pack. */
  _packs: LevelPackSummary[];
}
