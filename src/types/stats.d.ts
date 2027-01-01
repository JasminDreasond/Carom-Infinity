/// <reference path="./reflexive.d.ts" />

/**
 * One `CGameStats` block of `Stats.dat`.
 *
 * The same shape is used by `Career Totals`, `Career Best`,
 * `Last Game Played`, `All Players Totals`, `All Players Best` and
 * `Current Game`.
 */
interface ProfileGameStats extends ReflexiveObject {
  __class__?: 'CGameStats';
  /** First round of the run. */
  'Starting Round Number'?: number;
  /** Last round of the run. */
  'Ending Round Number'?: number;
  /** Bricks destroyed during the run. */
  'Bricks Destroyed'?: number;
  /** Coins collected during the run. */
  'Coins Collected'?: number;
  /** Lives left when the run ended. */
  'Num Lives Left'?: number;
  /** Balls lost during the run. */
  'Balls Lost'?: number;
  /** Points scored during the run. */
  'Points Scored'?: number;
  /** Gold rings collected during this level. */
  'Gold Rings Collected This Level This Time'?: number;
  /** Extra points for player one in multiplayer. */
  'MultiPlayer Points Scored 0'?: number;
  /** Extra points for player two in multiplayer. */
  'MultiPlayer Points Scored 1'?: number;
  /** Extra points for player three in multiplayer. */
  'MultiPlayer Points Scored 2'?: number;
  /** Seconds played during the run. */
  'Seconds Played'?: number;
  /** Start timestamp, kept as a string when it would lose precision. */
  'Start Time'?: number | string;
  /** End timestamp. */
  'End Time'?: number | string;
  /** Difficulty the run was played on. */
  'Level Of Difficulty'?: number;
  /** `1` when a cheat was used. */
  'Used Cheat'?: number;
  /** Number of games finished. */
  'Games Finished'?: number;
  /** Game type of the run. */
  'Game Type'?: string;
}

/**
 * One `CPlayerStatsForRoundSet` entry of `Stats.dat`.
 */
interface PlayerRoundSetStats extends ReflexiveObject {
  __class__?: 'CPlayerStatsForRoundSet';
  /** Name of the level set. */
  'Round Set Name'?: string;
  /** Round the player last selected. */
  'Last Selected Starting Round'?: number;
  /** Serialized suspended game, when there is one. */
  'Suspended Game'?: string | ReflexiveObject;
  /** Totals across every attempt. */
  'Career Totals'?: ProfileGameStats;
  /** Best run so far. */
  'Career Best'?: ProfileGameStats;
  /** Last run played. */
  'Last Game Played'?: ProfileGameStats;
  /** Number of rounds completed. */
  'Number Of Rounds Completed'?: number;
  /** One ring bitmask per round. */
  'Which Rings Found Each Round'?: {
    __class__?: 'Array';
    'Item Count'?: number;
    'Which Rings Found'?: number | number[];
  };
  /** One CRC per round. */
  'CRC For Ring Found Each Round'?: {
    __class__?: 'Array';
    'Item Count'?: number;
    'CRC For Ring Found'?: number | number[];
  };
  /** Rating upload state. */
  'Rating Data'?: ReflexiveObject;
  /** `1` when the level set was check marked. */
  'Has Been Check Marked'?: number;
  /** `1` when the level set was revealed. */
  'Has Been Revealed'?: number;
  /** Current non-easy streak. */
  'Consecutive Non Easy Levels Beat'?: number;
  /** Current insane streak. */
  'Consecutive Insane Levels Beat'?: number;
}

/**
 * One `CPlayerStatsForQuest` entry of `Stats.dat`.
 */
interface PlayerQuestStats extends ReflexiveObject {
  __class__?: 'CPlayerStatsForQuest';
  /** Name of the campaign. */
  'Quest Name'?: string;
  /** Lives left in the campaign. */
  'Num Lives Left'?: number;
}

/**
 * One `CPlayerStats` entry of `Stats.dat`.
 */
interface PlayerStats extends ReflexiveObject {
  __class__?: 'CPlayerStats';
  /** Tutorials, achievements and achievement work variables. */
  'Dynamic Properties'?: ReflexiveObject;
  /** Player name. */
  Name?: string;
  /** Selected ship style sheet. */
  'Ship Art'?: string;
  /** Selected ball. */
  'Ball Art'?: string;
  /** Last difficulty selected. */
  Difficulty?: number;
  /** Per-level-set progress. */
  'Stats For Round Sets'?: {
    __class__?: 'Array';
    'Item Count'?: number;
    'Round Set'?: PlayerRoundSetStats | PlayerRoundSetStats[];
  };
  /** Per-campaign lives. */
  'Stats For Quests'?: {
    __class__?: 'Array';
    'Item Count'?: number;
    Quest?: PlayerQuestStats | PlayerQuestStats[];
  };
  /** Campaign selected in the level browser. */
  'Quest Selected'?: string;
  /** Round set selected in the level browser. */
  'Selected Round Set'?: string;
  /** `1` when a round set is selected. */
  'A RoundSet Has Been Selected'?: number;
  /** Experience points earned. */
  'Experience Points'?: number;
  /** Last game type played. */
  'Last Selected Game Type'?: string;
  /** Catalog filter left by the player. */
  CatalogFilter?: ReflexiveObject;
  /** Win stats of the standard quest. */
  'Standard Quest Win Stats'?: ReflexiveObject;
  /** Win stats of the second episode. */
  'Episode 2 Quest Win Stats'?: ReflexiveObject;
  /** Win stats of the ring master quest. */
  'Ring Master Win Stats'?: ReflexiveObject;
  /** `1` when the game already suggested the other modes. */
  'Has Seen Suggest Other Modes'?: number;
}

/**
 * The `Stats.dat` player profile (`CStats`).
 */
interface Stats extends ReflexiveObject {
  __class__?: 'CStats';
  /** One entry per player. */
  Players?: {
    __class__?: 'Array';
    'Item Count'?: number;
    Player?: PlayerStats | PlayerStats[];
  };
  /** Index of the current player. */
  'Current Player'?: number;
  /** Extra demo time granted by the installation. */
  'Demo Time Extensions'?: number;
  /** Launches since the last version check. */
  'Program Launches Since Version Check'?: number;
  /** Totals across every player. */
  'All Players Totals'?: ProfileGameStats;
  /** Best run across every player. */
  'All Players Best'?: ProfileGameStats;
  /** Game currently in progress. */
  'Current Game'?: ProfileGameStats;
  /** Server session id. */
  SessionID?: number;
  /** Total number of launches. */
  'Program Launches'?: number;
  /** Frames drawn. */
  'Frames Running'?: number;
  /** Frames played in any mode. */
  'Frames Played'?: number;
  /** Frames played in the old Mouse Party mode. */
  'Frames Played Mouse Party'?: number;
  /** Catalog endpoints the game last talked to. */
  'URL Directory'?: ReflexiveObject;
}
