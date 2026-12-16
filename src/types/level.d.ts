/// <reference path="./reflexive.d.ts" />
/// <reference path="./level-brick.d.ts" />

/**
 * A level pack, as written to `data/levels/<path>.<ext>.json`.
 *
 * The file is a `CRoundSetUserMade` document: a little metadata plus a
 * {@link ReflexiveList} of rounds. Every `.RicochetI` and `.RicochetLW` file
 * has this shape; a bare `.Ricochet` file is a single {@link BrickLayout}
 * instead (see {@link LevelDocument}).
 *
 * The raw Reflexive tree is kept verbatim, so every original key and its order
 * survive the round-trip. The properties below are the ones the game actually
 * reads; anything else is preserved but not described here.
 */
interface LevelPackFile {
  /** Discriminator written by the serializer. */
  __class__?: 'CRoundSetUserMade';
  /** Pack author, shown by the level browser. */
  Author?: string | number;
  /** Pack description, shown by the level browser. */
  Description?: string | number;
  /** Index of the round the pack thumbnail was captured from. */
  'Round To Get Image From'?: number;
  /**
   * Named brick layers declared by the pack.
   *
   * It reuses the {@link BrickLayout} shape (and the `Brick Layer Effect` item
   * key) even though the items are whole rounds in the files that ship with
   * the game.
   */
  'Brick Layer Effects'?: ReflexiveList<BrickLayout | string, 'Brick Layer Effect'>;
  /** The rounds of the pack, in play order. */
  'Round List': ReflexiveList<BrickLayout, 'Round'>;
}

/**
 * Any file of `Resources/Rounds/`.
 *
 * - A `.RicochetI` / `.RicochetLW` file is a {@link LevelPackFile}.
 * - A bare `.Ricochet` file is a single {@link BrickLayout} round.
 */
type LevelDocument = LevelPackFile | BrickLayout;

/**
 * A level pack.
 *
 * @deprecated Use {@link LevelPackFile}; kept because the builders and the
 * `data/levels/` type mapping refer to this name.
 */
type LevelPack = LevelPackFile;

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
