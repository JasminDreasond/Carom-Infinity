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
  /** Optional pack title, when the editor wrote one. */
  'Display Name'?: string | number;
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
 * A quest is the campaign index: the level browser shows one entry per
 * {@link QuestPlanet}, and each planet points at the `Round Set` (a level file
 * path without extension) the game loads when the player picks it. The three
 * files that ship with the game are `Ricochet Infinity.Quest.txt`,
 * `Episode 2.Quest.txt` and `Other Adventures.Quest.txt`.
 */
interface Quest {
  /** Discriminator written by the serializer. */
  __class__?: 'CQuest';
  /** Name of the campaign, e.g. `Ricochet Infinity`. */
  'Display Name'?: string;
  /** Planets of the campaign, in the order the level browser shows them. */
  Planets?: ReflexiveList<QuestPlanet, 'Planet'>;
  /** Icon of the campaign in the quest selection screen. */
  'Quest Image'?: string;
  /** Sort key; the campaign with the lowest rank is listed first. */
  'Sort Rank'?: number;
  /** Blurb shown under the campaign name. */
  Description?: string;
  /** Identifier of the campaign. */
  'Quest ID'?: number;
  /** Number of locked planets the player may still enter. */
  'Number Of Playable Locked Planets'?: number;
}

/**
 * One planet of a {@link Quest}.
 *
 * A planet is a thin wrapper around a `Round Set`: it owns the artwork of the
 * planet in the selection screen and the level pack that is loaded when the
 * player picks it.
 */
interface QuestPlanet {
  /** Discriminator written by the serializer. */
  __class__?: 'CPlanetInfo';
  /** Name shown in the level browser, e.g. `Ricochet Station`. */
  'Display Name'?: string;
  /** Blurb shown under the planet name. */
  Description?: string;
  /**
   * Level pack the planet plays, relative to `Resources/` and without the
   * extension, e.g. `Rounds/Planets STANDARD Pack/1 Main 1 Ricochet Station`.
   *
   * This is the value the level builder resolves to a file on disk.
   */
  'Round Set'?: string;
  /** How many planets must be completed before this one unlocks. */
  'Unlock After Completing'?: number;
  /** Small planet image. */
  'Small Planet Image'?: string;
  /** Medium planet image. */
  'Medium Planet Image'?: string;
  /** Large planet image. */
  'Large Planet Image'?: string;
  /** Backgrounds the planet may pick from, e.g. `Environments/Space/Space`. */
  Environments?: ReflexiveList<string, 'Environment'>;
  /** Difficulty, from `1` to `5`. */
  Difficulty?: number;
}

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
