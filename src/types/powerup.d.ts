/**
 * A parsed power-up.
 */
interface PowerUp {
  key: string;
  class: string;
  name: string;
  specialtyName: string;
  description: string;
  sequence: string;
  sound: string;
  karma: string;
  score: number;
  dropSpeed: number;
  weight: number;
  cheat: string;
  raw: Record<string, any>;
}

/**
 * A `.PowerUp` definition.
 */
interface RawPowerUp {
  __class__?: string;
  Name?: string;
  'Specialty Name'?: string;
  Description?: string;
  'Primary Sequence'?: string;
  'Activation Sound'?: string;
  'Karma Type'?: string;
  'Collection Score'?: string;
  'Drop Speed'?: string;
  'Occurrence Frequency Weighting'?: string;
  'Cheat Code'?: string;
}
