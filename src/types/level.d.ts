/**
 * A single brick inside a round.
 */
interface RawBrick {
  __class__?: string;
  'Brick ID'?: string;
  'Brick Position'?: string;
  'Style Sheet'?: string;
  'Scale X'?: string;
  'Scale Y'?: string;
  Rotate?: string;
  Tint?: string;
  Name?: string;
  PlugIns?: Record<string, unknown>;
}

/**
 * A single round (level) inside a level pack.
 */
interface RawRound {
  __class__?: string;
  'Display Name'?: string;
  Author?: string;
  Source?: string;
  'Background Type'?: string;
  'Canvas Color'?: string;
  'Blank Background Color'?: string;
  'Note 1'?: string;
  'Note 2'?: string;
  'Note 3'?: string;
  'Note 4'?: string;
  'Note 5'?: string;
  [note: `Note ${number}`]: string | undefined;
  Bricks?: { Brick?: RawBrick | RawBrick[] };
}

/**
 * A `.RicochetI` level pack (or a single-round brick layout).
 */
interface RawLevelFile extends RawRound {
  Description?: string;
  'Round List'?: { Round?: RawRound | RawRound[] };
}

/**
 * A parsed brick inside a round.
 */
interface RoundBrick {
  id: number;
  class: string;
  name: string;
  x: number;
  y: number;
  style: string;
  scaleX: number;
  scaleY: number;
  rotate: number;
  tint: number[];
  plugins: Record<string, unknown> | null;
  extra: Record<string, unknown>;
}

/**
 * A parsed round (level).
 */
interface Round {
  index: number;
  name: string;
  author: string;
  notes: string[];
  source: string;
  background: string;
  canvasColor: string;
  blankColor: string;
  bricks: RoundBrick[];
}

/**
 * A parsed level pack.
 */
interface LevelPack {
  key: string;
  slug: string;
  name: string;
  author: string;
  description: string;
  roundCount: number;
  rounds: Round[];
}

/**
 * A parsed planet inside a quest.
 */
interface Planet {
  name: string;
  description: string;
  roundSet: string;
  slug: string;
  difficulty: number;
  smallImage: string;
  medImage: string;
  largeImage: string;
  environments: string[];
}

/**
 * A parsed quest.
 */
interface Quest {
  file: string;
  questId: number;
  description: string;
  image: string;
  planets: Planet[];
}

/**
 * The result of building quests and level packs.
 */
interface QuestAndLevelsResult {
  quests: Quest[];
  packs: Array<Omit<LevelPack, 'rounds'> & { roundNames: string[] }>;
}

/**
 * `Environments` block of a quest planet.
 */
interface RawPlanetEnvironments {
  Environment?: string | string[];
}

/**
 * A single planet inside a `.Quest.txt` file.
 */
interface RawPlanet {
  __class__?: string;
  'Round Set'?: string;
  'Display Name'?: string;
  Description?: string;
  Difficulty?: string;
  'Small Planet Image'?: string;
  'Medium Planet Image'?: string;
  'Large Planet Image'?: string;
  Environments?: RawPlanetEnvironments;
}

/**
 * A `.Quest.txt` file.
 */
interface RawQuest {
  __class__?: string;
  'Quest ID'?: string;
  Description?: string;
  'Quest Image'?: string;
  Planets?: { Planet?: RawPlanet | RawPlanet[] };
}
