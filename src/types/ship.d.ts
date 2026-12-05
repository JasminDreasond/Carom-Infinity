/**
 * A parsed player ship.
 */
interface Ship {
  key: string;
  name: string;
  sequence: string;
  bigSequence: string;
  iconSequence: string;
  largerEngines: number;
  specialties: string[];
  description: string;
}

/**
 * A `.PlayerShipStyleSheet.txt` definition.
 */
interface RawShip {
  'Ship Specialty Power-Ups'?: { 'Ship Specialty Power-Up'?: string | string[] };
  'Ship Sequence'?: string;
  'Ship Has Larger Engines'?: string;
  'Ship Specialty Description'?: string;
}
