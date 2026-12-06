/// <reference path="./reflexive.d.ts" />

/**
 * A level pack, as written to `data/levels/<slug>.json`.
 *
 * `rounds` keeps the raw Reflexive tree of every round, in file order, so the
 * original keys, values and their order are preserved.
 */
interface LevelPack {
  /** Path relative to `Resources/Rounds/`, without the extension. */
  key: string;
  /** URL-safe identifier derived from {@link key}. */
  slug: string;
  /** File name without its extension. */
  name: string;
  /** Raw rounds, in file order. */
  rounds: ReflexiveObject[];
}

/**
 * A level pack as listed in `quests.json` (rounds replaced by their names).
 */
interface LevelPackSummary {
  /** Path relative to `Resources/Rounds/`, without the extension. */
  key: string;
  /** URL-safe identifier derived from {@link key}. */
  slug: string;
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
 * The result of building quests and level packs.
 *
 * Every level pack is written to its own file (`levels/<slug>.json`), so the
 * result is a flat map of `slug -> LevelPack` plus two bookkeeping entries:
 * `_quests` (the parsed `.Quest.txt` files) and `_packs` (the summaries).
 *
 * The leading underscore keeps both indexes out of the per-pack item count while
 * a single folder still holds everything the level browser needs.
 */
interface QuestAndLevelsResult {
  [slug: string]: LevelPack | Record<string, Quest> | LevelPackSummary[];
  /** Every `.Quest.txt` file, keyed by file name. */
  _quests: Record<string, Quest>;
  /** One entry per level pack. */
  _packs: LevelPackSummary[];
}

/**
 * A parsed `.Quest.txt` file.
 *
 * The raw Reflexive tree is kept verbatim (key order included); only numeric
 * values are converted.
 */
type Quest = ReflexiveObject;
