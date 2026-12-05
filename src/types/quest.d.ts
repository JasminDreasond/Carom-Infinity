/** `Environments` block of a quest planet. */
export interface RawPlanetEnvironments {
  Environment?: string | string[];
}

/** A single planet inside a `.Quest.txt` file. */
export interface RawPlanet {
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

/** A `.Quest.txt` file. */
export interface RawQuest {
  __class__?: string;
  'Quest ID'?: string;
  Description?: string;
  'Quest Image'?: string;
  Planets?: { Planet?: RawPlanet | RawPlanet[] };
}
