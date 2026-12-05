/** A single brick inside a round. */
export interface RawBrick {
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

/** A single round (level) inside a level pack. */
export interface RawRound {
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

/** A `.RicochetI` level pack (or a single-round brick layout). */
export interface RawLevelFile extends RawRound {
  Description?: string;
  'Round List'?: { Round?: RawRound | RawRound[] };
}
